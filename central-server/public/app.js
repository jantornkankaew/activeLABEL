const state = {
  view: 'tower',
  customerId: 'all',
  snap: null,
  ordersLayout: 'list',
  ordersStatus: 'all',
  ordersQuery: '',
  ordersSort: 'newest',
  ordersPage: 1,
  ordersPageSize: 10,
  ordersSelected: new Set(),
  procTab: 'pos', // 'pos' | 'hgrn' | 'scorecards'
  wmsTab: 'stock', // 'stock' | 'tms'
  arTab: 'invoices', // 'invoices' | 'bn' | 'receipts' | 'pdc'
  financeTab: 'tb', // 'tb' | 'recon' | 'pnl' | 'bs' | 'tax' | 'ap' | 'journal'
  serviceTab: 'desk', // 'desk' | 'fleet' | 'telemetry'
  serviceLayout: 'list', // 'list' | 'kanban'
  studioTab: 'accounts', // 'accounts' | 'plans'
  studioAdmin: null,
  masterTab: 'customers',
};

const VIEW_META = {
  tower: ['Control Tower', 'Single-glance zero-touch order-to-cash & procure-to-pay with full provenance'],
  orders: ['Commercial & Orders', 'Origin → RFQ → Tiered QT → PO → PR/SPO → INV → BN → DO → GRN → RC'],
  procurement: ['Procurement & 3-Way Match', 'PR trigger reasons, SPO/RPO, HGRN QC register & 0.5% 3-Way Match'],
  wms: ['Warehouse & Delivery (WMS/TMS)', 'SKU Stock Cards (OB → Movements = On-Hand) & TMS zone routes with full order links'],
  ar: ['AR, Billing & Treasury', 'AR Invoices, Billing Notes (BN), ALL Official Receipts (RC), PDC Cheques & WHT 50 ทวิ'],
  finance: ['AP & Financial Statements', 'Trial Balance T-Ledger drill-down, Sub-Ledger Recon, AP & PV register, GL Journal'],
  service: ['Service Desk, RMA & Telemetry', 'Field Service FSM (Dispatch · Parts · SLA · Billing · Job Sheet), Printer Fleet PM & Telemetry'],
  studio: ['Studio Plans & Accounts', 'Manage customer 1:1 / Team accounts, package quotas, feature flags & upgrade requests'],
  master: ['Master Data & Policy Rules', 'Full CRUD for Customers, Suppliers, Products, Fleet, Chart of Accounts & 12 Auto Rules'],
};

const RULE_LABELS = [
  ['autoTelemetryForecast', '01 · Telemetry Forecast & PM', 'Auto-create RFQ on low rolls & Printhead PM ticket at 25km'],
  ['autoQuote', '02 · Auto Tiered Quotation', 'Generate QT (+VAT 7%) unless marked Custom-Spec manual estimator'],
  ['autoCreditCheck', '03 · Credit Gate Check', 'Hold PO when credit limit exceeded or 90+d overdue AR exists'],
  ['autoStockReserveAndSpo', '04 · Stock Reserve & Back-to-Back SPO', 'Reserve hub stock & auto-issue PR → SPO/RPO for shortfalls'],
  ['autoVendorFulfill', '05 · Auto Vendor EDI Fulfill', 'Auto-advance supplier ship & QC pass HGRN (for Full Auto demo)'],
  ['auto3WayMatch', '06 · 3-Way Match AP Posting', 'Auto-match PO = HGRN = Vendor Bill (0.5% tol) & clear GRNI → AP'],
  ['autoInvoice', '07 · Auto Tax Invoice & AR', 'Issue INV (+VAT 7%) and post balanced AR/Revenue/VAT journal'],
  ['autoDispatchAndRoute', '08 · Auto DO & Zone Route', 'Issue DO, post COGS GL & assign stop to zone fleet driver'],
  ['autoBillingNote', '09 · Auto Billing Note (BN)', 'Group 2+ unbilled customer invoices into Billing Note'],
  ['autoPaymentReceipt', '10 · Auto QR Payment Reconcile', 'Auto-reconcile open AR via PromptPay QR webhook in cycle'],
  ['autoDunning', '11 · Auto Dunning & T+30 Hold', 'Advance T-3/T+1/T+7/T+30 stages & auto credit-hold overdue'],
  ['autoAfterSalesAndRma', '12 · Auto Warranty & RMA', 'Open warranty/barcode check ticket automatically on GRN/POD'],
];

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const money = (v) => `฿${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const moneyInt = (v) => `฿${Math.round(Number(v || 0)).toLocaleString('en-US')}`;
const fmtDate = (sec) => (sec ? new Date(sec * 1000).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' }) : '-');
const fmtTime = (sec) => (sec ? new Date(sec * 1000).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-');

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.getElementById('toastStack').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (res.status === 401 && data.code === 'ADMIN_AUTH_REQUIRED') {
    showAdminGate(true);
    const err = new Error(data.error || 'Admin sign-in required.');
    err.code = 'ADMIN_AUTH_REQUIRED';
    throw err;
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.reason || `Request failed (${res.status})`);
  }
  return data;
}

function showAdminGate(visible) {
  const gate = document.getElementById('adminAuthGate');
  if (gate) gate.hidden = !visible;
}

function statusBadge(s) {
  const map = {
    rfq_requested: ['b-slate', 'RFQ'],
    quoted: ['b-blue', 'Quoted'],
    ordered: ['b-indigo', 'PO / Prep'],
    invoiced: ['b-amber', 'Invoiced'],
    shipped: ['b-blue', 'Shipped'],
    received: ['b-green', 'Closed (GRN)'],
    cancelled: ['b-red', 'Cancelled'],
    po_issued: ['b-blue', 'PO Issued'],
    supplier_shipped: ['b-amber', 'In Transit'],
    partial_received: ['b-amber', 'Partial QC'],
    qc_rejected: ['b-red', 'QC Rejected'],
    pending: ['b-slate', 'Pending'],
    variance_hold: ['b-red', 'Variance Hold'],
    matched_ap: ['b-green', 'Matched AP'],
    out_for_delivery: ['b-blue', 'Out for Delivery'],
    delivered: ['b-green', 'Delivered (POD)'],
    rerouted: ['b-amber', 'Re-routed'],
    failed: ['b-red', 'Failed'],
    paid: ['b-green', 'Paid'],
    partial: ['b-amber', 'Partial'],
    billed: ['b-indigo', 'Billed'],
    unbilled: ['b-slate', 'Unbilled'],
    open: ['b-amber', 'Open'],
    assigned: ['b-blue', 'Assigned'],
    diagnosing: ['b-indigo', 'Diagnosing'],
    waiting_parts: ['b-red', 'Waiting Parts'],
    resolved: ['b-green', 'Resolved'],
    pending_clear: ['b-amber', 'Pending Clear'],
    cleared: ['b-green', 'Cleared'],
    bounced: ['b-red', 'Bounced'],
    OK: ['b-green', 'OK'],
    NEAR_LIMIT: ['b-amber', 'Near Limit'],
    OVER_LIMIT: ['b-red', 'Over Limit'],
    HOLD: ['b-red', 'CREDIT HOLD'],
    OPEN: ['b-green', 'OPEN'],
    CLOSED: ['b-red', 'CLOSED'],
    SALES_SHORTFALL: ['b-indigo', 'Sales Shortfall'],
    AUTO_ROP: ['b-amber', 'Auto-ROP'],
    MANUAL_PR: ['b-slate', 'Manual PR'],
  };
  const [cls, lbl] = map[s] || ['b-slate', s || '-'];
  return `<span class="badge ${cls}">${esc(lbl)}</span>`;
}

function docPill(type, no, label = null) {
  if (!no) return '';
  return `<a class="doc-pill" href="/api/v2/doc/${encodeURIComponent(type)}/${encodeURIComponent(no)}" target="_blank" rel="noopener">${esc(label || no)}</a>`;
}

/* Universal clickable Provenance / Lineage Chip */
function lineageChip(refNo, label = null, extraCls = '') {
  if (!refNo) return '';
  return `<button type="button" class="lin-chip ${extraCls}" data-lineage="${esc(refNo)}" title="Trace full origin → downstream lineage">${esc(label || refNo)}</button>`;
}

/* Custom SelectField (role="listbox", Escape dismissal, Active Blue ✓ checkmark) */
function selectHtml(id, options, selectedValue, placeholder = 'Select…') {
  const sel = options.find((o) => String(o.value) === String(selectedValue));
  const opts = options
    .map((o) => {
      const isSel = String(o.value) === String(selectedValue);
      return `<div class="csel-opt ${isSel ? 'selected' : ''}" role="option" data-val="${esc(o.value)}" aria-selected="${isSel}">
        <span>${esc(o.label)}</span>
        <span style="display:flex;align-items:center;gap:4px;">${o.meta ? `<span class="card-sub">${esc(o.meta)}</span>` : ''}<span class="csel-chk">${isSel ? '✓' : ''}</span></span>
      </div>`;
    })
    .join('');
  return `<div class="csel" data-csel="${esc(id)}" data-value="${esc(selectedValue ?? '')}">
    <button type="button" class="csel-btn" aria-haspopup="listbox" aria-expanded="false">${esc(sel ? sel.label : placeholder)}</button>
    <div class="csel-menu" role="listbox">${opts}</div>
  </div>`;
}

function bindSelects(root, onChange) {
  root.querySelectorAll('.csel').forEach((wrap) => {
    if (wrap.dataset.bound) return;
    wrap.dataset.bound = '1';
    const btn = wrap.querySelector('.csel-btn');
    const menu = wrap.querySelector('.csel-menu');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.csel.open').forEach((x) => {
        if (x !== wrap) {
          x.classList.remove('open');
          x.querySelector('.csel-btn')?.setAttribute('aria-expanded', 'false');
        }
      });
      wrap.classList.toggle('open');
      btn.setAttribute('aria-expanded', wrap.classList.contains('open') ? 'true' : 'false');
    });
    menu.querySelectorAll('.csel-opt').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.val;
        wrap.dataset.value = val;
        btn.textContent = opt.querySelector('span').textContent;
        menu.querySelectorAll('.csel-opt').forEach((x) => {
          const isSel = x === opt;
          x.classList.toggle('selected', isSel);
          x.setAttribute('aria-selected', isSel ? 'true' : 'false');
          const chk = x.querySelector('.csel-chk');
          if (chk) chk.textContent = isSel ? '✓' : '';
        });
        wrap.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
        if (onChange) onChange(wrap.dataset.csel, val);
      });
    });
  });
}

document.addEventListener('click', () => {
  document.querySelectorAll('.csel.open').forEach((x) => {
    x.classList.remove('open');
    x.querySelector('.csel-btn')?.setAttribute('aria-expanded', 'false');
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.csel.open').forEach((x) => {
      x.classList.remove('open');
      x.querySelector('.csel-btn')?.setAttribute('aria-expanded', 'false');
    });
    if (document.getElementById('drawer').classList.contains('open')) closeDrawer();
  }
});

/* NumberField Stepper (- / input / +) */
function numberFieldHtml(id, value, { min = null, max = null, step = 1, dataAttr = '' } = {}) {
  const attrs = [
    id ? `id="${esc(id)}"` : '',
    dataAttr,
    min !== null ? `min="${min}"` : '',
    max !== null ? `max="${max}"` : '',
    `step="${step}"`,
    `value="${esc(value ?? 0)}"`,
  ].filter(Boolean).join(' ');
  return `<div class="nfield" data-step="${step}" ${min !== null ? `data-min="${min}"` : ''} ${max !== null ? `data-max="${max}"` : ''}>
    <button type="button" class="nfield-btn" data-nf-dec aria-label="Decrease">−</button>
    <input class="nfield-input" type="number" ${attrs} />
    <button type="button" class="nfield-btn" data-nf-inc aria-label="Increase">+</button>
  </div>`;
}

function bindNumberFields(root, onChange) {
  root.querySelectorAll('.nfield').forEach((wrap) => {
    if (wrap.dataset.bound) return;
    wrap.dataset.bound = '1';
    const inp = wrap.querySelector('.nfield-input');
    const step = Number(wrap.dataset.step) || 1;
    const min = wrap.dataset.min !== undefined ? Number(wrap.dataset.min) : -Infinity;
    const max = wrap.dataset.max !== undefined ? Number(wrap.dataset.max) : Infinity;
    const clampVal = (v) => {
      let n = Number(v);
      if (!Number.isFinite(n)) n = min !== -Infinity ? min : 0;
      n = Math.max(min, Math.min(max, n));
      return Number.isInteger(step) ? Math.round(n) : Math.round(n * 100) / 100;
    };
    wrap.querySelector('[data-nf-dec]').addEventListener('click', () => {
      inp.value = String(clampVal((Number(inp.value) || 0) - step));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (onChange) onChange(inp);
    });
    wrap.querySelector('[data-nf-inc]').addEventListener('click', () => {
      inp.value = String(clampVal((Number(inp.value) || 0) + step));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (onChange) onChange(inp);
    });
    if (onChange) inp.addEventListener('input', () => onChange(inp));
  });
}

/* Global Lineage click delegator so EVERY provenance chip works inside views AND drawers */
document.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-lineage]');
  if (chip) {
    e.preventDefault();
    e.stopPropagation();
    openLineageDrawer(chip.dataset.lineage);
    return;
  }
  const acct = e.target.closest('[data-gl-acct]');
  if (acct) {
    e.preventDefault();
    e.stopPropagation();
    openAccountLedgerDrawer(acct.dataset.glAcct);
    return;
  }
  const card = e.target.closest('[data-stock-card]');
  if (card) {
    e.preventDefault();
    e.stopPropagation();
    openStockCardDrawer(card.dataset.stockCard);
  }
});

/* Drawer Helpers */
function openDrawer(title, sub, html, onMount) {
  document.getElementById('drawerTitle').textContent = title;
  document.getElementById('drawerSub').textContent = sub || '';
  const body = document.getElementById('drawerBody');
  body.innerHTML = html;
  document.getElementById('drawerBackdrop').hidden = false;
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer').setAttribute('aria-hidden', 'false');
  bindSelects(body);
  bindNumberFields(body);
  if (onMount) onMount(body);
}

function closeDrawer() {
  document.getElementById('drawerBackdrop').hidden = true;
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer').setAttribute('aria-hidden', 'true');
}

document.getElementById('drawerCloseBtn').addEventListener('click', closeDrawer);
document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

/* ==================== UNIVERSAL AUDIT INSPECTOR DRAWERS ==================== */
async function openLineageDrawer(refNo) {
  try {
    const lin = await api(`/api/v2/lineage/${encodeURIComponent(refNo)}`);
    const chainHtml = (lin.chain || [])
      .map(
        (n) => `<div class="lin-node ${n.active ? 'active' : ''}">
          <div style="min-width:0;flex:1;">
            <div class="lin-stage">${esc(n.stage)} ${n.active ? '<span class="badge b-green">Viewing</span>' : ''}</div>
            <div class="lin-title">${esc(n.title)}</div>
            <div class="lin-detail">${esc(n.detail || '')}${n.at ? ` · <span class="card-sub">${fmtDate(n.at)} ${fmtTime(n.at)}</span>` : ''}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;flex-shrink:0;">
            ${n.refNo && !n.active ? lineageChip(n.refNo, 'Trace') : ''}
            ${n.printableType ? docPill(n.printableType, n.refNo, 'A4 PDF') : ''}
          </div>
        </div>`,
      )
      .join('');

    const jrnHtml = (lin.journals || []).length
      ? lin.journals
          .map(
            (j) => `<div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--surface-2);font-size:11.5px;">
              <div style="display:flex;justify-content:space-between;gap:6px;">
                <b>${esc(j.jrn_no)}</b>
                <span class="badge b-slate">${esc(j.source_module)}</span>
              </div>
              <div class="card-sub" style="margin-bottom:4px;">${esc(j.memo)}</div>
              ${j.lines.map((l) => `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;"><span style="min-width:0;flex:1;overflow-wrap:anywhere;">${esc(l.account_code)} · ${esc(l.account_name)}</span><span class="num" style="flex-shrink:0;white-space:nowrap;">${l.dr > 0 ? `<b style="color:var(--blue-dark);">Dr ${money(l.dr)}</b>` : `<span style="color:var(--green-dark);">Cr ${money(l.cr)}</span>`}</span></div>`).join('')}
            </div>`,
          )
          .join('')
      : '<div class="card-sub">No GL journal impact on this reference yet.</div>';

    const movHtml = (lin.movements || []).length
      ? `<div class="table-wrap"><table><thead><tr><th>SKU</th><th>Type</th><th>Bucket</th><th class="num">Delta</th><th>Ref</th></tr></thead>
          <tbody>${lin.movements.map((m) => `<tr><td class="mono">${esc(m.sku)}</td><td><span class="badge b-slate">${esc(m.movement_type)}</span></td><td>${esc(m.bucket)}</td><td class="num" style="font-weight:700;color:${m.qty_delta >= 0 ? 'var(--green-dark)' : 'var(--red)'};">${m.qty_delta > 0 ? '+' : ''}${m.qty_delta}</td><td class="mono">${esc(m.ref_no)}</td></tr>`).join('')}</tbody>
        </table></div>`
      : '<div class="card-sub">No warehouse stock movements linked to this reference.</div>';

    openDrawer(
      `Document Lineage · ${lin.refNo}`,
      `${lin.title} — ${lin.subtitle}`,
      `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        ${statusBadge(lin.status)}
        ${lin.printableType ? `<a class="btn btn-primary btn-xs" href="/api/v2/doc/${encodeURIComponent(lin.printableType)}/${encodeURIComponent(lin.refNo)}" target="_blank" rel="noopener">Open Printable A4 PDF</a>` : ''}
        ${lin.orderId ? `<button class="btn btn-ghost btn-xs" id="linOpenOrder">Open Order Lifecycle →</button>` : ''}
        ${lin.poNo ? `<button class="btn btn-ghost btn-xs" id="linOpenPo">Open 3-Way Match →</button>` : ''}
        ${lin.ticketNo ? `<button class="btn btn-ghost btn-xs" id="linOpenSrv">Open Service Workbench →</button>` : ''}
      </div>
      <div>
        <div class="card-sub" style="font-weight:700;margin-bottom:6px;">END-TO-END PROVENANCE CHAIN (ORIGIN → DOWNSTREAM)</div>
        <div class="lin-chain">${chainHtml}</div>
      </div>
      <div>
        <div class="card-sub" style="font-weight:700;margin-bottom:6px;">POSTED GL JOURNALS (Dr = Cr)</div>
        <div style="display:flex;flex-direction:column;gap:6px;">${jrnHtml}</div>
      </div>
      <div>
        <div class="card-sub" style="font-weight:700;margin-bottom:6px;">WAREHOUSE STOCK MOVEMENTS</div>
        ${movHtml}
      </div>`,
      (body) => {
        body.querySelector('#linOpenOrder')?.addEventListener('click', () => {
          state.view = 'orders'; updateChrome(); renderView(); openOrderDrawer(lin.orderId);
        });
        body.querySelector('#linOpenPo')?.addEventListener('click', () => {
          state.view = 'procurement'; updateChrome(); renderView(); openPoMatchDrawer(lin.poNo);
        });
        body.querySelector('#linOpenSrv')?.addEventListener('click', () => {
          state.view = 'service'; state.serviceTab = 'desk'; updateChrome(); renderView(); openServiceCaseDrawer(lin.ticketNo);
        });
      },
    );
  } catch (err) {
    toast(`Lineage lookup failed: ${err.message}`, 'err');
  }
}

async function openAccountLedgerDrawer(code) {
  try {
    const res = await api(`/api/v2/gl-account/${encodeURIComponent(code)}`);
    const { account, entries, closingBalance } = res;
    openDrawer(
      `T-Ledger · ${account.code}`,
      `${account.name} (${account.category} · Normal ${account.normal_side})`,
      `<div class="card" style="background:var(--blue-soft);box-shadow:none;display:flex;justify-content:space-between;align-items:center;">
        <span>Closing Balance (Normal ${esc(account.normal_side)})</span>
        <b class="num" style="font-size:16px;color:var(--blue-dark);">${money(closingBalance)}</b>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date / JRN</th><th>Source Ref</th><th class="num">Dr</th><th class="num">Cr</th><th class="num">Running</th></tr></thead>
        <tbody>${entries.map((e) => `<tr>
          <td><b class="mono">${esc(e.jrn_no)}</b><div class="card-sub">${fmtDate(e.created_at)}</div></td>
          <td>${lineageChip(e.ref_no)}<div class="card-sub">${esc(e.memo)}</div></td>
          <td class="num">${e.dr > 0 ? money(e.dr) : '-'}</td>
          <td class="num">${e.cr > 0 ? money(e.cr) : '-'}</td>
          <td class="num"><b>${money(e.runningBalance)}</b></td>
        </tr>`).join('') || '<tr><td colspan="5" class="card-sub">No journal postings yet.</td></tr>'}</tbody>
      </table></div>`,
    );
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function openStockCardDrawer(sku) {
  try {
    const res = await api(`/api/v2/wms/stock-card/${encodeURIComponent(sku)}`);
    const { product: p, movements, reconciledOnHand, computedOnHand } = res;
    openDrawer(
      `Stock Card · ${p.sku}`,
      `${p.name} — 0 → OB → Movements → Current On-Hand`,
      `<div class="card" style="background:${reconciledOnHand ? 'var(--green-soft)' : 'var(--red-soft)'};box-shadow:none;display:flex;justify-content:space-between;align-items:center;">
        <span>${reconciledOnHand ? '✓ ∑ Movements matches On-Hand exactly' : '⚠ Movement mismatch'}</span>
        <b class="num">${computedOnHand} / ${p.on_hand} ${esc(p.unit)}</b>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date / Type</th><th>Source Ref</th><th>Bucket</th><th class="num">Delta</th><th class="num">Run OH</th><th class="num">Run Q</th></tr></thead>
        <tbody>${movements.map((m) => `<tr>
          <td><span class="badge b-slate">${esc(m.movement_type)}</span><div class="card-sub">${fmtDate(m.created_at)}</div></td>
          <td>${lineageChip(m.ref_no)}<div class="card-sub">${esc(m.note)}</div></td>
          <td>${esc(m.bucket)}</td>
          <td class="num" style="font-weight:700;color:${m.qty_delta >= 0 ? 'var(--green-dark)' : 'var(--red)'};">${m.qty_delta > 0 ? '+' : ''}${m.qty_delta}</td>
          <td class="num"><b>${m.runningOnHand}</b></td>
          <td class="num">${m.runningQuarantine}</td>
        </tr>`).join('')}</tbody>
      </table></div>`,
    );
  } catch (err) {
    toast(err.message, 'err');
  }
}

/* Data Loader */
async function loadData(silent = false) {
  try {
    const [snap, studioAdmin] = await Promise.all([
      api(`/api/v2/bootstrap?customerId=${encodeURIComponent(state.customerId)}`),
      api('/api/v2/studio/admin/overview').catch(() => null),
    ]);
    state.snap = snap;
    if (studioAdmin) state.studioAdmin = studioAdmin;
    updateChrome();
    renderView();
  } catch (err) {
    if (err.code === 'ADMIN_AUTH_REQUIRED') return;
    if (!silent) toast(`Load failed: ${err.message}`, 'err');
  }
}

function updateChrome() {
  const s = state.snap;
  if (!s) return;
  const [t, sub] = VIEW_META[state.view] || VIEW_META.tower;
  document.getElementById('pageTitle').textContent = t;
  document.getElementById('pageSub').textContent = sub;

  document.querySelectorAll('#mainNav .nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === state.view);
  });

  const excEl = document.getElementById('badgeExceptions');
  excEl.textContent = String(s.kpis.openExceptions);
  excEl.hidden = s.kpis.openExceptions === 0;
  document.getElementById('badgeOrders').textContent = String(s.kpis.totalOrders);
  document.getElementById('badgePos').textContent = String(s.kpis.openSpoCount);
  document.getElementById('badgeStops').textContent = String(s.kpis.outForDelivery);
  document.getElementById('badgeTickets').textContent = String(s.kpis.openTickets);
  const upgEl = document.getElementById('badgeStudioUpgrades');
  if (upgEl) {
    const upgCnt = Number(state.studioAdmin?.pendingUpgradeCount || 0);
    upgEl.textContent = String(upgCnt);
    upgEl.hidden = upgCnt === 0;
  }

  const healthy = s.kpis.glBalanced && s.kpis.subledgerReconciled;
  const glChip = document.getElementById('glHealthChip');
  glChip.className = `gl-chip ${healthy ? 'ok' : 'bad'}`;
  glChip.querySelector('.lbl').textContent = healthy ? 'GL Balanced · Reconciled' : (s.kpis.glBalanced ? 'Check Sub-Ledger!' : 'GL UNBALANCED!');
  document.getElementById('daemonLabel').textContent = `${s.automation.mode.toUpperCase()} · ${s.automation.enabled ? '15s Daemon ON' : 'Paused'}`;

  const picker = document.getElementById('globalCustomerPicker');
  picker.innerHTML = selectHtml(
    'globalCust',
    [{ value: 'all', label: 'All Customers' }, ...s.customers.map((c) => ({ value: c.customerId, label: c.customerName }))],
    state.customerId,
  );
  bindSelects(picker, (_, val) => {
    state.customerId = val;
    state.ordersPage = 1;
    state.ordersSelected.clear();
    loadData();
  });
}

function navigateTarget(target) {
  if (!target) return;
  const [v, sub] = target.split(':');
  state.view = v;
  if (v === 'orders' && sub) state.ordersStatus = sub;
  if (v === 'wms' && sub) state.wmsTab = sub;
  if (v === 'ar' && sub) state.arTab = sub;
  if (v === 'finance' && sub) state.financeTab = sub;
  if (v === 'service' && sub) state.serviceTab = sub;
  if (v === 'procurement' && sub) state.procTab = sub;
  updateChrome();
  renderView();
}

/* ==================== VIEW 1: CONTROL TOWER ==================== */
function renderControlTower() {
  const s = state.snap;
  const { kpis, automation, exceptions, forecasts, stageMetrics } = s;
  const activeMode = automation.mode;

  const excHtml = exceptions.length
    ? exceptions
        .map(
          (e) => `<div class="exc-card ${e.severity === 'high' ? 'high' : ''}">
            <div style="min-width:0;flex:1;">
              <div class="exc-title">${statusBadge(e.category)} ${lineageChip(e.ref_no)} ${esc(e.title)}</div>
              <div class="exc-reason">${esc(e.party_name)} · ${esc(e.reason)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
              <button class="btn btn-ghost btn-xs" data-inspect-exc="${esc(e.id)}">Inspect →</button>
              <button class="btn btn-xs ${e.severity === 'high' ? 'btn-danger' : 'btn-amber'}" data-resolve-exc="${esc(e.id)}">
                ${e.suggested_action === 'APPROVE_CREDIT_OVERRIDE' ? 'Approve Override'
                  : e.suggested_action === 'APPROVE_3WAY_VARIANCE' ? 'Approve Variance'
                    : e.suggested_action === 'CLEAR_CHEQUE' ? 'Clear Cheque'
                      : e.suggested_action === 'CONFIRM_POD' ? 'Mark POD'
                        : 'Resolve'}
              </button>
            </div>
          </div>`,
        )
        .join('')
    : '<div class="card-sub" style="padding:18px;text-align:center;">✓ Zero open exceptions — autonomous flow is completely clear.</div>';

  const logsHtml = (automation.logs || [])
    .slice(0, 14)
    .map(
      (l) => `<div class="log-row">
        <span class="log-time">${fmtTime(l.created_at)}</span>
        <span class="badge ${l.outcome === 'executed' ? 'b-green' : l.outcome === 'held' ? 'b-red' : 'b-slate'}">${esc(l.outcome)}</span>
        <div>${lineageChip(l.ref_no)} · ${esc(l.detail)}</div>
      </div>`,
    )
    .join('');

  const lowFc = forecasts.slice(0, 5).map(
    (f) => `<tr>
      <td><b>${esc(f.customerName)}</b><div class="card-sub">${esc(f.sku)}</div></td>
      <td class="num"><b>${Number(f.est_rolls_on_hand).toFixed(1)}</b> rolls</td>
      <td class="num">${f.last_auto_order_id ? lineageChip(f.last_auto_order_id) : '-'}</td>
      <td class="num">${f.est_rolls_on_hand <= f.auto_rfq_threshold ? '<span class="badge b-red">Low</span>' : '<span class="badge b-green">OK</span>'}</td>
    </tr>`,
  ).join('');

  return `
    <div class="mode-strip">
      <div class="toolbar-group">
        <span class="card-sub" style="font-weight:700;">MODE</span>
        <div class="seg">
          <button class="seg-btn ${activeMode === 'auto' ? 'active' : ''}" data-mode="auto">Full Auto</button>
          <button class="seg-btn ${activeMode === 'hybrid' ? 'active' : ''}" data-mode="hybrid">Hybrid</button>
          <button class="seg-btn ${activeMode === 'manual' ? 'active' : ''}" data-mode="manual">Manual</button>
        </div>
        <button class="btn btn-xs ${automation.enabled ? 'btn-success' : 'btn-ghost'}" id="toggleDaemonBtn">
          ${automation.enabled ? '● 15s Daemon ON' : '○ Daemon Paused'}
        </button>
        <span class="card-sub">Opening: ${s.openingDocNo ? lineageChip(s.openingDocNo) : '-'} · Last: ${automation.lastRunAt ? fmtTime(automation.lastRunAt) : '—'}</span>
      </div>
      <div class="sim-bar">
        <span class="card-sub" style="font-weight:700;">SIMULATOR:</span>
        <button class="sim-pill" data-sim="telemetry_depletion">+ Telemetry Depletion</button>
        <button class="sim-pill" data-sim="multiline_order">+ Multi-Line Order</button>
        <button class="sim-pill" data-sim="qr_payment">+ QR Payment</button>
        <button class="sim-pill" data-sim="3way_variance">+ 3-Way Variance</button>
        <button class="sim-pill" data-sim="rma_cn">+ RMA → CN</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-lbl">Pipeline Value</div><div class="kpi-val">${moneyInt(kpis.pipelineValue)}</div><div class="kpi-meta">${kpis.totalOrders} orders · Net Sales ${moneyInt(kpis.netSales)}</div></div>
      <div class="kpi green"><div class="kpi-lbl">Bank &amp; Cash (1110)</div><div class="kpi-val">${moneyInt(kpis.bankBalance)}</div><div class="kpi-meta">Gross Margin ${kpis.grossMarginPct}% · Net Inc ${moneyInt(kpis.netIncome)}</div></div>
      <div class="kpi ${kpis.totalArOpen > 0 ? 'amber' : 'green'}"><div class="kpi-lbl">Open AR / AP</div><div class="kpi-val">${moneyInt(kpis.totalArOpen)}</div><div class="kpi-meta">AP Payable: ${moneyInt(kpis.totalApOpen)} · ${kpis.pendingCheques} PDC</div></div>
      <div class="kpi ${kpis.openExceptions > 0 || !kpis.subledgerReconciled ? 'red' : 'green'}"><div class="kpi-lbl">Inventory &amp; GL Health</div><div class="kpi-val">${moneyInt(kpis.totalStockValue)}</div><div class="kpi-meta">${kpis.openExceptions} exceptions · ${kpis.subledgerReconciled ? 'Sub-Ledger 100% Match' : 'Check Recon!'}</div></div>
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <div class="card-title">7-Stage Connected Lifecycle Flow</div>
          <div class="card-sub">Every document links end-to-end — click any chip across the ERP to trace full lineage</div>
        </div>
        <button class="btn btn-ghost btn-xs" data-goto="finance:recon">
          ${kpis.subledgerReconciled ? '✓ GL & Sub-Ledger Reconciled' : '⚠ Check Reconciliation'}
        </button>
      </div>
      <div class="flow-map">
        ${(stageMetrics || [])
          .map(
            (m) => `
          <button class="flow-node ${m.health === 'alert' ? 'alert' : ''}" data-goto="${esc(m.target)}">
            <div class="flow-top">
              <span class="flow-step">${esc(m.step)}</span>
              <span class="health-dot ${esc(m.health)}"></span>
            </div>
            <span class="flow-name">${esc(m.name)}</span>
            <span class="flow-val">${m.count}</span>
            ${m.value !== null ? `<span class="flow-money">${moneyInt(m.value)}</span>` : ''}
            <span class="flow-sub">${esc(m.sub)}</span>
          </button>`,
          )
          .join('')}
      </div>
    </section>

    <div class="split-2">
      <section class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Attention Needed <span class="badge ${exceptions.length ? 'b-red' : 'b-green'}">${exceptions.length}</span></div>
            <div class="card-sub">Trace full lineage, inspect, or approve in 1 click</div>
          </div>
        </div>
        <div class="list-stack">${excHtml}</div>
      </section>

      <div style="display:flex;flex-direction:column;gap:14px;">
        <section class="card">
          <div class="card-head">
            <div class="card-title">Live Auto-Pilot Stream</div>
            <span class="card-sub">Click any ref chip to trace origin</span>
          </div>
          <div class="list-stack" style="max-height:220px;">${logsHtml}</div>
        </section>

        <section class="card">
          <div class="card-head">
            <div class="card-title">Telemetry Roll Depletion Watch</div>
            <button class="btn btn-ghost btn-xs" data-goto="service:telemetry">View All Forecasts →</button>
          </div>
          <div class="table-wrap"><table><thead><tr><th>Customer / SKU</th><th class="num">Est. Left</th><th class="num">Auto-RFQ</th><th class="num">State</th></tr></thead><tbody>${lowFc || '<tr><td colspan="4" class="card-sub">No forecasts yet</td></tr>'}</tbody></table></div>
        </section>
      </div>
    </div>
  `;
}

/* ==================== VIEW 2: COMMERCIAL & ORDERS ==================== */
function orderProgressPct(o) {
  const map = { rfq_requested: 16, quoted: 33, ordered: 50, invoiced: 67, shipped: 84, received: 100, cancelled: 0 };
  return map[o.status] ?? 0;
}

function renderOriginTag(o) {
  if (o.source === 'auto_telemetry') return `<span class="origin-tag tel">Telemetry</span> ${lineageChip(o.originRef, o.originRef, 'origin')}`;
  if (o.requiresManualQuote) return `<span class="origin-tag custom">Custom Spec (Manual QT)</span>`;
  return `<span class="origin-tag">${esc(o.originRef || o.source)}</span>`;
}

function renderOrders() {
  const s = state.snap;
  let list = [...(s.orderData.rfqs || [])];
  if (state.ordersStatus !== 'all') list = list.filter((o) => o.status === state.ordersStatus);
  const q = state.ordersQuery.trim().toLowerCase();
  if (q) {
    list = list.filter((o) => [o.id, o.qtNo, o.poNo, o.invNo, o.doNo, o.spoNo, o.originRef, o.customerName, o.itemName, o.sku].some((v) => String(v || '').toLowerCase().includes(q)));
  }
  list.sort((a, b) => {
    if (state.ordersSort === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0);
    if (state.ordersSort === 'value_desc') return (b.grandTotal || b.subtotal || 0) - (a.grandTotal || a.subtotal || 0);
    if (state.ordersSort === 'qty_desc') return (b.qty || 0) - (a.qty || 0);
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / state.ordersPageSize));
  if (state.ordersPage > totalPages) state.ordersPage = totalPages;
  const paged = state.ordersLayout === 'list'
    ? list.slice((state.ordersPage - 1) * state.ordersPageSize, state.ordersPage * state.ordersPageSize)
    : list;

  const statuses = [
    ['all', 'All'],
    ['rfq_requested', 'RFQ'],
    ['quoted', 'Quoted'],
    ['ordered', 'PO / Prep'],
    ['invoiced', 'Invoiced'],
    ['shipped', 'Shipped'],
    ['received', 'GRN Closed'],
    ['cancelled', 'Cancelled'],
  ];

  const selectedCount = state.ordersSelected.size;
  const bulkBar = selectedCount > 0 && state.ordersLayout === 'list'
    ? `<div class="bulk-bar">
        <b>${selectedCount} order(s) selected</b>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-xs" data-bulk-act="quote">Issue QT</button>
          <button class="btn btn-ghost btn-xs" data-bulk-act="accept">Confirm PO</button>
          <button class="btn btn-ghost btn-xs" data-bulk-act="invoice">Issue INV</button>
          <button class="btn btn-ghost btn-xs" data-bulk-act="ship">Dispatch DO</button>
          <button class="btn btn-success btn-xs" data-bulk-act="receive">Mark GRN</button>
          <button class="btn btn-danger btn-xs" data-bulk-act="cancel">Cancel</button>
          <button class="btn btn-ghost btn-xs" id="clearSelBtn">Clear</button>
        </div>
      </div>`
    : '';

  const mainBody =
    state.ordersLayout === 'kanban'
      ? `<div class="kanban">
          ${statuses
            .slice(1, 7)
            .map(([key, lbl]) => {
              const col = list.filter((o) => o.status === key);
              const colTotal = col.reduce((sum, o) => sum + Number(o.grandTotal || o.subtotal || 0), 0);
              return `<div class="k-col">
                <div class="k-head"><span>${lbl} (${col.length})</span><span class="num" style="color:var(--blue-dark);">${moneyInt(colTotal)}</span></div>
                ${col
                  .map(
                    (o) => `<div class="k-card" data-open-order="${esc(o.id)}">
                      <div style="display:flex;justify-content:space-between;gap:6px;">
                        <b class="mono">${esc(o.id)}</b>
                        ${o.holdReason ? '<span class="badge b-red">HOLD</span>' : `<span class="card-sub">${o.marginPct}% GP</span>`}
                      </div>
                      <div style="font-weight:700;font-size:12px;">${esc(o.customerName)}</div>
                      <div>${renderOriginTag(o)}</div>
                      <div class="card-sub">${esc(o.itemName)} · ${o.qty} ${esc(o.unit)}</div>
                      <div class="bar-track"><div class="bar-fill ${o.status === 'received' ? 'green' : ''}" style="width:${orderProgressPct(o)}%"></div></div>
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                        <b class="num">${moneyInt(o.grandTotal || o.subtotal)}</b>
                        <span class="card-sub">Open →</span>
                      </div>
                    </div>`,
                  )
                  .join('')}
              </div>`;
            })
            .join('')}
        </div>`
      : `${bulkBar}
        <div class="table-wrap"><table>
          <thead><tr>
            <th style="width:32px;"><input type="checkbox" id="ordSelAll" ${paged.length > 0 && paged.every((o) => state.ordersSelected.has(o.id)) ? 'checked' : ''} /></th>
            <th>Order / Linked Chain</th><th>Customer &amp; Origin</th><th>Lines</th><th class="num">Total (incl. VAT)</th><th class="num">Margin</th><th>Status</th><th>Action</th>
          </tr></thead>
          <tbody>
            ${paged
              .map(
                (o) => `<tr>
                  <td><input type="checkbox" data-ord-chk="${esc(o.id)}" ${state.ordersSelected.has(o.id) ? 'checked' : ''} /></td>
                  <td>
                    ${lineageChip(o.id)}
                    <div style="display:flex;flex-wrap:wrap;gap:3px;margin-top:3px;">
                      ${docPill('qt', o.qtNo)}${docPill('po', o.poNo)}${docPill('spo', o.spoNo)}${docPill('inv', o.invNo)}${docPill('bn', o.bnNo)}${docPill('do', o.doNo)}${docPill('grn', o.grnNo)}
                    </div>
                  </td>
                  <td><b>${esc(o.customerName)}</b><div style="margin-top:3px;">${renderOriginTag(o)}</div></td>
                  <td>${esc(o.itemName)}<div class="card-sub">${o.lineCount} line(s) · ${o.qty} ${esc(o.unit)}</div></td>
                  <td class="num"><b>${money(o.grandTotal || o.subtotal)}</b></td>
                  <td class="num"><span class="badge ${o.marginPct >= 20 ? 'b-green' : 'b-amber'}">${o.marginPct}%</span></td>
                  <td>${statusBadge(o.status)}${o.holdReason ? `<div class="card-sub" style="color:var(--red);">${esc(o.holdReason)}</div>` : ''}</td>
                  <td><button class="btn btn-ghost btn-xs" data-open-order="${esc(o.id)}">Manage →</button></td>
                </tr>`,
              )
              .join('') || '<tr><td colspan="8" class="card-sub" style="padding:18px;text-align:center;">No orders match filter.</td></tr>'}
          </tbody>
        </table></div>
        <div class="pager">
          <span>Showing ${paged.length} of ${totalItems} order(s) · Page ${state.ordersPage} / ${totalPages}</span>
          <div class="toolbar-group">
            <button class="btn btn-ghost btn-xs" id="ordPrevPage" ${state.ordersPage <= 1 ? 'disabled' : ''}>← Prev</button>
            <button class="btn btn-ghost btn-xs" id="ordNextPage" ${state.ordersPage >= totalPages ? 'disabled' : ''}>Next →</button>
          </div>
        </div>`;

  return `
    <div class="card">
      <div class="toolbar">
        <div class="seg">
          ${statuses.map(([k, l]) => `<button class="seg-btn ${state.ordersStatus === k ? 'active' : ''}" data-ord-status="${k}">${l} (${s.orderData.countsByStatus[k] ?? 0})</button>`).join('')}
        </div>
        <div class="toolbar-group">
          <input class="input" id="ordersSearch" placeholder="Search RFQ / EV / INV…" value="${esc(state.ordersQuery)}" style="width:180px;" />
          <div style="width:145px;">${selectHtml('ordSort', [
            { value: 'newest', label: 'Newest Updated' },
            { value: 'oldest', label: 'Oldest First' },
            { value: 'value_desc', label: 'Value High → Low' },
            { value: 'qty_desc', label: 'Qty High → Low' },
          ], state.ordersSort)}</div>
          <div class="seg">
            <button class="seg-btn ${state.ordersLayout === 'list' ? 'active' : ''}" data-ord-layout="list">List</button>
            <button class="seg-btn ${state.ordersLayout === 'kanban' ? 'active' : ''}" data-ord-layout="kanban">Kanban</button>
          </div>
          <a class="btn btn-ghost btn-sm" href="/api/rfq/export.csv" target="_blank">CSV</a>
          <button class="btn btn-primary btn-sm" id="newOrderBtn">+ New Order</button>
        </div>
      </div>
    </div>
    <section class="card">${mainBody}</section>
  `;
}

function openOrderDrawer(orderId) {
  const o = state.snap.orderData.rfqs.find((x) => x.id === orderId);
  if (!o) return;
  const lineRows = (o.lines || [])
    .map(
      (l) => `<tr>
        <td><b>${esc(l.sku)}</b><div class="card-sub">${esc(l.item_name)}</div></td>
        <td class="num">${l.qty}</td>
        <td class="num">${l.reserved_qty}</td>
        <td class="num">${l.discount_pct}%</td>
        <td class="num">${money(l.line_total)}</td>
      </tr>`,
    )
    .join('');

  const stages = [
    ['1. RFQ', !!o.id],
    ['2. QT', !!o.qtNo],
    ['3. PO', !!o.poNo],
    ['4. INV', !!o.invNo],
    ['5. DO', !!o.doNo],
    ['6. GRN', !!o.grnNo],
  ];
  const activeIdx = stages.findIndex(([, done]) => !done);
  const stepperHtml = `<div class="stepper-6">${stages
    .map(([lbl, done], idx) => {
      const cls = o.status === 'cancelled'
        ? (done ? 'done' : '')
        : o.holdReason && idx === 2
          ? 'hold'
          : done
            ? 'done'
            : idx === activeIdx
              ? 'curr'
              : '';
      return `<div class="step-item ${cls}">${done ? '✓ ' : ''}${lbl}</div>`;
    })
    .join('')}</div>`;

  const actions = [];
  if (o.status === 'rfq_requested') actions.push(`<button class="btn btn-primary btn-sm" data-ord-act="quote">Issue Quotation (QT)</button>`);
  if (o.status === 'quoted' || o.holdReason) actions.push(`<button class="btn btn-primary btn-sm" data-ord-act="confirm-po">Confirm PO</button>`);
  if (o.holdReason) actions.push(`<button class="btn btn-amber btn-sm" data-ord-act="override-po">Approve Credit Override</button>`);
  if (o.status === 'ordered') actions.push(`<button class="btn btn-primary btn-sm" data-ord-act="invoice">Issue Tax Invoice (INV)</button>`);
  if (o.status === 'invoiced') actions.push(`<button class="btn btn-primary btn-sm" data-ord-act="dispatch">Dispatch DO &amp; Route</button>`);
  if (o.status === 'shipped') actions.push(`<button class="btn btn-success btn-sm" data-ord-act="grn">Confirm GRN (POD)</button>`);
  if (!o.invNo && o.status !== 'cancelled') actions.push(`<button class="btn btn-danger btn-sm" data-ord-act="cancel">Cancel &amp; Release Stock</button>`);

  const supplyHtml = (o.linkedPos || []).length
    ? (o.linkedPos || []).map((po) => `<div class="check-row" style="margin-top:4px;"><div>${lineageChip(po.pr_no || po.po_no)} → ${lineageChip(po.po_no)} ${po.hgrn_no ? `→ ${lineageChip(po.hgrn_no)}` : ''}<div class="card-sub">${esc(po.supplier_name)} · ${esc(po.trigger_detail || '')}</div></div>${statusBadge(po.status)}</div>`).join('')
    : '';

  const rcHtml = (o.receipts || []).length
    ? (o.receipts || []).map((r) => `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">${docPill('rc', r.no)} ${r.wht_cert_no ? docPill('wht', r.wht_cert_no) : ''} <span class="card-sub">${esc(r.method)} · Net ${money(r.net_amount)} (${esc(r.cheque_status)})</span></div>`).join('')
    : '';

  const html = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div style="display:flex;gap:6px;align-items:center;">${statusBadge(o.status)} ${lineageChip(o.id, 'Full Lineage')}</div>
      <span class="badge b-blue">Gross Margin: ${o.marginPct}% (${money(o.marginAmount)})</span>
    </div>
    <div class="card" style="background:var(--surface-2);box-shadow:none;padding:9px 12px;">
      <div class="card-sub" style="font-weight:700;">ORIGIN / ที่มาของเอกสาร</div>
      <div style="margin-top:3px;">${renderOriginTag(o)}</div>
      <div class="card-sub" style="margin-top:2px;">${esc(o.originDetail || o.note || '')}</div>
    </div>
    ${stepperHtml}
    ${o.holdReason ? `<div class="exc-card high"><div><b>Credit Gate Hold</b><div class="exc-reason">${esc(o.holdReason)}</div></div></div>` : ''}
    <div>
      <div class="card-sub" style="font-weight:700;margin-bottom:6px;">LINKED A4 DOCUMENTS</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${docPill('rfq', o.id)}${docPill('qt', o.qtNo)}${docPill('po', o.poNo)}${docPill('pr', o.prNo)}${docPill('spo', o.spoNo)}${docPill('hgrn', o.hgrnNo)}${docPill('inv', o.invNo)}${docPill('bn', o.bnNo)}${docPill('do', o.doNo)}${docPill('grn', o.grnNo)}
        ${(o.cnDns || []).map((n) => docPill(n.kind.toLowerCase(), n.no)).join('')}
      </div>
      ${supplyHtml ? `<div style="margin-top:8px;"><div class="card-sub" style="font-weight:700;">BACK-TO-BACK SUPPLY CHAIN (PR → SPO → HGRN)</div>${supplyHtml}</div>` : ''}
      ${rcHtml ? `<div style="margin-top:8px;"><div class="card-sub" style="font-weight:700;">SETTLEMENT (RC &amp; WHT 50 ทวิ)</div>${rcHtml}</div>` : ''}
    </div>
    <div class="table-wrap"><table><thead><tr><th>SKU / Line</th><th class="num">Qty</th><th class="num">Resv</th><th class="num">Disc</th><th class="num">Total</th></tr></thead><tbody>${lineRows}</tbody></table></div>
    <div style="display:flex;justify-content:flex-end;gap:14px;font-size:12.5px;">
      <span>Subtotal: <b class="num">${money(o.subtotal)}</b></span>
      <span>VAT 7%: <b class="num">${money(o.vatAmount)}</b></span>
      <span>Grand: <b class="num" style="color:var(--blue);">${money(o.grandTotal)}</b></span>
    </div>
    ${actions.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">${actions.join('')}</div>` : ''}
    ${
      o.invNo
        ? `<div class="card" style="background:var(--surface-2);box-shadow:none;">
            <div class="card-title" style="font-size:12px;margin-bottom:8px;">Issue Credit / Debit Note (CN / DN)</div>
            <div class="form-grid">
              <div class="field"><label>Type</label>${selectHtml('cnKind', [{ value: 'CN', label: 'Credit Note (CN)' }, { value: 'DN', label: 'Debit Note (DN)' }], 'CN')}</div>
              <div class="field"><label>Amount (Excl. VAT)</label>${numberFieldHtml('cnAmount', 500, { min: 1, step: 50 })}</div>
              <div class="field full"><label>Reason</label><input class="input" id="cnReason" placeholder="Price adjustment / damaged rolls" /></div>
            </div>
            <button class="btn btn-amber btn-sm" id="issueCnBtn" style="margin-top:8px;">Post CN/DN to AR &amp; GL</button>
          </div>`
        : ''
    }
    <div>
      <div class="card-sub" style="font-weight:700;margin-bottom:6px;">ORDER AUDIT TIMELINE</div>
      <div class="timeline">
        ${(o.audit || []).map((a) => `<div class="tl-item"><b>${esc(a.stage)}</b> · ${esc(a.note)}<div class="tl-meta">${fmtDate(a.created_at)} ${fmtTime(a.created_at)} · ${esc(a.actor)}</div></div>`).join('')}
      </div>
    </div>
  `;

  openDrawer(o.id, `${o.customerName} · ${o.paymentTerms}`, html, (body) => {
    body.querySelectorAll('[data-ord-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.ordAct;
        try {
          if (act === 'override-po') await api(`/api/v2/orders/${o.id}/confirm-po`, 'POST', { bypassCredit: true });
          else {
            const r = await api(`/api/v2/orders/${o.id}/${act}`, 'POST', {});
            if (r.held) toast(`Held by Credit Gate: ${r.reason}`, 'err');
            else toast(`Updated ${o.id} (${act})`, 'ok');
          }
          closeDrawer();
          await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    });
    const cnBtn = body.querySelector('#issueCnBtn');
    if (cnBtn) {
      cnBtn.addEventListener('click', async () => {
        try {
          const kind = body.querySelector('[data-csel="cnKind"]').dataset.value;
          const amount = Number(body.querySelector('#cnAmount').value);
          const reason = body.querySelector('#cnReason').value || 'Adjustment';
          await api(`/api/v2/orders/${o.id}/cn-dn`, 'POST', { kind, amount, reason });
          toast(`Issued ${kind} for ${o.invNo}`, 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    }
  });
}

function openNewOrderDrawer() {
  const s = state.snap;
  const custOpts = s.customers.map((c) => ({ value: c.customerId, label: c.customerName, meta: c.tier }));
  const prodOpts = s.products.map((p) => ({ value: p.sku, label: `${p.sku} · ${p.name}`, meta: `฿${p.base_price}` }));
  let draftLines = [{ sku: s.products[0]?.sku || 'LBL-50x25-DT', qty: 10 }];
  let manualQt = false;

  const renderLines = (body) => {
    const box = body.querySelector('#draftLinesBox');
    box.innerHTML = draftLines
      .map(
        (l, idx) => `<div style="display:grid;grid-template-columns:1fr 112px 30px;gap:6px;align-items:center;margin-bottom:6px;">
          ${selectHtml(`dlSku_${idx}`, prodOpts, l.sku)}
          ${numberFieldHtml('', l.qty, { min: 1, step: 1, dataAttr: `data-dl-qty="${idx}"` })}
          <button type="button" class="icon-btn" data-dl-rm="${idx}" ${draftLines.length === 1 ? 'disabled' : ''}>✕</button>
        </div>`,
      )
      .join('');
    bindSelects(box, (id, val) => { draftLines[Number(id.split('_')[1])].sku = val; updatePreview(body); });
    bindNumberFields(box, (inp) => { draftLines[Number(inp.dataset.dlQty)].qty = Math.max(1, Number(inp.value) || 1); updatePreview(body); });
    box.querySelectorAll('[data-dl-rm]').forEach((btn) => {
      btn.addEventListener('click', () => { draftLines.splice(Number(btn.dataset.dlRm), 1); renderLines(body); updatePreview(body); });
    });
  };

  const updatePreview = (body) => {
    const cid = body.querySelector('[data-csel="newOrdCust"]')?.dataset.value || custOpts[0]?.value;
    const cust = s.customers.find((c) => c.customerId === cid);
    const tierDisc = cust?.tier === 'ENTERPRISE' ? 0.05 : cust?.tier === 'VIP' ? 0.03 : 0;
    let sub = 0;
    for (const l of draftLines) {
      const p = s.products.find((x) => x.sku === l.sku);
      if (!p) continue;
      let u = p.base_price;
      if (l.qty >= p.tier2_qty && p.tier2_price > 0) u = p.tier2_price;
      else if (l.qty >= p.tier1_qty && p.tier1_price > 0) u = p.tier1_price;
      sub += u * (1 - tierDisc) * l.qty;
    }
    const vat = sub * 0.07;
    body.querySelector('#ordPreview').innerHTML = `Tier: <b>${esc(cust?.tier || 'STANDARD')}</b> · Est. Subtotal: <b>${money(sub)}</b> + VAT 7%: <b>${money(vat)}</b> = <b style="color:var(--blue);">${money(sub + vat)}</b>`;
  };

  openDrawer(
    'New Multi-Line Sales Order',
    'Automatic volume-tier pricing & full origin tracking',
    `<div class="field"><label>Customer</label>${selectHtml('newOrdCust', custOpts, custOpts[0]?.value)}</div>
     <div>
       <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
         <label style="font-size:11px;font-weight:700;color:var(--ink-2);">ORDER LINES</label>
         <button class="btn btn-ghost btn-xs" id="addLineBtn">+ Add SKU Line</button>
       </div>
       <div id="draftLinesBox"></div>
     </div>
     <div class="card" style="background:var(--blue-soft);border-color:#BAE6FD;box-shadow:none;font-size:12px;" id="ordPreview"></div>
     <div class="rule-item"><div><b>Custom Spec (Manual Estimator QT)</b><span>Hold RFQ for manual pricing instead of auto-quoting</span></div><button type="button" class="switch" id="swManualQt"></button></div>
     <div class="field"><label>Note / Origin Detail</label><input class="input" id="newOrdNote" placeholder="Optional customer PO / spec note" /></div>
     <button class="btn btn-primary" id="submitNewOrdBtn">Create Order</button>`,
    (body) => {
      renderLines(body);
      updatePreview(body);
      bindSelects(body, () => updatePreview(body));
      body.querySelector('#swManualQt').addEventListener('click', (e) => { manualQt = !manualQt; e.currentTarget.classList.toggle('on', manualQt); });
      body.querySelector('#addLineBtn').addEventListener('click', () => { draftLines.push({ sku: s.products[1]?.sku || s.products[0].sku, qty: 5 }); renderLines(body); updatePreview(body); });
      body.querySelector('#submitNewOrdBtn').addEventListener('click', async () => {
        try {
          const customerId = body.querySelector('[data-csel="newOrdCust"]').dataset.value;
          const note = body.querySelector('#newOrdNote').value;
          const res = await api('/api/v2/orders', 'POST', {
            customerId, lines: draftLines, note,
            originRef: manualQt ? 'CUSTOM-SPEC' : 'MANUAL-SALES',
            requiresManualQuote: manualQt,
            autoAdvance: !manualQt,
          });
          toast(`Created ${res.order.id}`, 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

/* ==================== VIEW 3: PROCUREMENT & 3-WAY MATCH ==================== */
function openNewPoDrawer() {
  const s = state.snap;
  const supOpts = s.suppliers.map((x) => ({ value: x.id, label: x.name, meta: `${x.lead_time_days}d` }));
  const prodOpts = s.products.map((x) => ({ value: x.sku, label: `${x.sku} · ${x.name}`, meta: `฿${x.std_cost}` }));
  let poLines = [{ sku: s.products[0]?.sku, qty: 20, unitCost: s.products[0]?.std_cost || 100 }];

  const renderLines = (body) => {
    const box = body.querySelector('#poLinesBox');
    box.innerHTML = poLines
      .map(
        (l, idx) => `<div style="display:grid;grid-template-columns:1fr 94px 104px 28px;gap:6px;align-items:center;margin-bottom:6px;">
          ${selectHtml(`poSku_${idx}`, prodOpts, l.sku)}
          ${numberFieldHtml('', l.qty, { min: 1, step: 1, dataAttr: `data-po-qty="${idx}"` })}
          ${numberFieldHtml('', l.unitCost, { min: 1, step: 5, dataAttr: `data-po-cost="${idx}"` })}
          <button type="button" class="icon-btn" data-po-rm="${idx}" ${poLines.length === 1 ? 'disabled' : ''}>✕</button>
        </div>`,
      )
      .join('');
    bindSelects(box, (id, val) => {
      const i = Number(id.split('_')[1]); poLines[i].sku = val;
      const p = s.products.find((x) => x.sku === val); if (p) poLines[i].unitCost = p.std_cost;
      renderLines(body);
    });
    bindNumberFields(box, (inp) => {
      if (inp.dataset.poQty !== undefined) poLines[Number(inp.dataset.poQty)].qty = Math.max(1, Number(inp.value) || 1);
      if (inp.dataset.poCost !== undefined) poLines[Number(inp.dataset.poCost)].unitCost = Math.max(0.01, Number(inp.value) || 0);
    });
    box.querySelectorAll('[data-po-rm]').forEach((btn) => btn.addEventListener('click', () => { poLines.splice(Number(btn.dataset.poRm), 1); renderLines(body); }));
  };

  openDrawer(
    'New Multi-Line Supplier PO (PR → RPO)',
    'Automatically generates Purchase Requisition (PR) provenance',
    `<div class="field"><label>Supplier</label>${selectHtml('poSup', supOpts, supOpts[0]?.value)}</div>
     <div>
       <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
         <label style="font-size:11px;font-weight:700;color:var(--ink-2);">PO LINES (SKU · QTY · UNIT COST)</label>
         <button class="btn btn-ghost btn-xs" id="addPoLineBtn">+ Add Line</button>
       </div>
       <div id="poLinesBox"></div>
     </div>
     <div class="field"><label>Requisition Reason</label><input class="input" id="poNote" placeholder="e.g. Seasonal safety stock buffer" /></div>
     <div class="field"><label>ETA Lead Days</label>${numberFieldHtml('poEtaDays', 3, { min: 1, max: 90, step: 1 })}</div>
     <button class="btn btn-primary" id="savePoBtn">Issue PR &amp; Multi-Line RPO</button>`,
    (body) => {
      renderLines(body);
      body.querySelector('#addPoLineBtn').addEventListener('click', () => { const p = s.products[1] || s.products[0]; poLines.push({ sku: p.sku, qty: 10, unitCost: p.std_cost }); renderLines(body); });
      body.querySelector('#savePoBtn').addEventListener('click', async () => {
        try {
          const supplierId = body.querySelector('[data-csel="poSup"]').dataset.value;
          const etaDays = Number(body.querySelector('#poEtaDays').value);
          const note = body.querySelector('#poNote').value;
          await api('/api/v2/procurement/po', 'POST', { kind: 'replenish', supplierId, lines: poLines, etaDays, note, triggerSource: 'MANUAL_PR' });
          toast('Issued PR & Supplier PO', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openPoMatchDrawer(poNo) {
  const po = state.snap.purchaseOrders.find((p) => p.po_no === poNo);
  if (!po) return;
  const totalPass = po.lines.reduce((acc, l) => acc + l.received_pass_qty * l.unit_cost, 0);
  const unbilled = Math.max(0, Math.round((totalPass - Number(po.matched_grn_subtotal || 0)) * 100) / 100);
  openDrawer(
    `3-Way Match · ${po.po_no}`,
    `${po.pr_no} · Unbilled HGRN Pass: ${money(unbilled)} (GRNI 2112)`,
    `<div class="field"><label>Vendor Invoice No.</label><input class="input" id="mInv" value="${esc(po.vendor_inv_no || `VINV-${po.po_no.slice(-4)}`)}" /></div>
     <div class="field"><label>Vendor Billed Subtotal (Excl. VAT)</label>${numberFieldHtml('mSub', po.vendor_inv_subtotal ?? unbilled, { min: 0, step: 10 })}</div>
     <div style="display:flex;gap:8px;flex-wrap:wrap;">
       <button class="btn btn-primary" id="matchBtn">Run 3-Way Match (0.5% Tol)</button>
       <button class="btn btn-amber" id="matchApproveBtn">Approve Variance &amp; Post AP</button>
     </div>`,
    (body) => {
      const go = async (approveVariance) => {
        try {
          const res = await api(`/api/v2/procurement/${po.po_no}/match-3way`, 'POST', {
            vendorInvNo: body.querySelector('#mInv').value,
            vendorSubtotal: Number(body.querySelector('#mSub').value),
            approveVariance,
          });
          toast(res.varianceHold ? `Held: ${res.reason}` : `Matched AP ${res.apNo} (GRNI cleared)`, res.varianceHold ? 'err' : 'ok');
          closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      };
      body.querySelector('#matchBtn').addEventListener('click', () => go(false));
      body.querySelector('#matchApproveBtn').addEventListener('click', () => go(true));
    },
  );
}

function renderProcurement() {
  const s = state.snap;
  const pos = s.purchaseOrders || [];
  const hgrns = pos.filter((p) => !!p.hgrn_no);
  const sups = s.suppliers || [];

  let body = '';
  if (state.procTab === 'hgrn') {
    body = `<section class="card">
      <div class="card-title" style="margin-bottom:8px;">Hub Receiving &amp; QC Register (HGRN)</div>
      <div class="table-wrap"><table>
        <thead><tr><th>HGRN / PO Chain</th><th>Supplier</th><th>Trigger / Origin</th><th class="num">Pass Qty</th><th class="num">Fail (Quar)</th><th>3-Way Match</th><th>Docs</th></tr></thead>
        <tbody>${hgrns.map((p) => {
          const pass = (p.lines || []).reduce((a, l) => a + l.received_pass_qty, 0);
          const fail = (p.lines || []).reduce((a, l) => a + l.received_fail_qty, 0);
          return `<tr>
            <td>${lineageChip(p.hgrn_no)}<div class="card-sub">${lineageChip(p.pr_no)} → ${lineageChip(p.po_no)}</div></td>
            <td><b>${esc(p.supplier_name)}</b><div class="card-sub">${fmtDate(p.received_at)}</div></td>
            <td>${statusBadge(p.trigger_source)} ${p.linked_order_id ? lineageChip(p.linked_order_id) : ''}</td>
            <td class="num" style="color:var(--green-dark);font-weight:700;">${pass}</td>
            <td class="num" style="${fail > 0 ? 'color:var(--red);font-weight:700;' : ''}">${fail}</td>
            <td>${statusBadge(p.match_status)}</td>
            <td>${docPill('hgrn', p.hgrn_no)} ${docPill('pr', p.pr_no)}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="7" class="card-sub">No HGRN receipts yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else if (state.procTab === 'scorecards') {
    body = `<section class="card">
      <div class="card-title" style="margin-bottom:10px;">Supplier Performance Scorecards</div>
      <div class="grid-3">
        ${sups.map((sup) => `<div class="card" style="background:var(--surface-2);box-shadow:none;">
          <b>${esc(sup.name)}</b>
          <div class="card-sub">Lead time: ${sup.lead_time_days}d · Terms: Net ${sup.terms_days}d</div>
          <div style="margin-top:8px;font-size:11.5px;">On-Time Delivery: <b>${sup.onTimePct}%</b> (${sup.on_time_count}/${sup.total_po_count})</div>
          <div class="bar-track"><div class="bar-fill ${sup.onTimePct >= 85 ? 'green' : 'amber'}" style="width:${sup.onTimePct}%"></div></div>
          <div style="margin-top:8px;font-size:11.5px;">QC Pass Rate: <b>${sup.qcPassPct}%</b> (${sup.qc_pass_qty}/${sup.qc_total_qty})</div>
          <div class="bar-track"><div class="bar-fill ${sup.qcPassPct >= 95 ? 'green' : 'amber'}" style="width:${sup.qcPassPct}%"></div></div>
        </div>`).join('')}
      </div>
    </section>`;
  } else {
    body = `<section class="card">
      <div class="table-wrap"><table>
        <thead><tr><th>PR → PO / HGRN</th><th>Origin / Why Ordered</th><th>Supplier</th><th>Items</th><th class="num">Total</th><th>Status</th><th>3-Way Match</th><th>Actions</th></tr></thead>
        <tbody>
          ${pos.map((po) => {
            const totalPass = (po.lines || []).reduce((a, l) => a + l.received_pass_qty * l.unit_cost, 0);
            const hasUnbilled = po.hgrn_no && totalPass - Number(po.matched_grn_subtotal || 0) > 0.01;
            return `<tr>
              <td>
                <div style="display:flex;gap:3px;flex-wrap:wrap;">${lineageChip(po.pr_no)} ${lineageChip(po.po_no)}</div>
                <div style="display:flex;gap:3px;margin-top:3px;flex-wrap:wrap;">${docPill(po.kind === 'replenish' ? 'rpo' : 'spo', po.po_no, 'A4 PO')} ${po.hgrn_no ? docPill('hgrn', po.hgrn_no) : ''}</div>
              </td>
              <td style="max-width:210px;">
                ${statusBadge(po.trigger_source)} ${po.linked_order_id ? lineageChip(po.linked_order_id) : ''}
                <div class="card-sub" style="margin-top:2px;">${esc(po.trigger_detail || '-')}</div>
              </td>
              <td><b>${esc(po.supplier_name)}</b><div class="card-sub">ETA ${esc(po.eta_date || '-')}</div></td>
              <td>${(po.lines || []).map((l) => `<div>${esc(l.sku)} × ${l.ordered_qty} <span class="card-sub">(P:${l.received_pass_qty}/F:${l.received_fail_qty})</span></div>`).join('')}</td>
              <td class="num"><b>${money(po.grand_total)}</b></td>
              <td>${statusBadge(po.status)}</td>
              <td>${statusBadge(po.match_status)}${po.match_note ? `<div class="card-sub">${esc(po.match_note)}</div>` : ''}</td>
              <td style="white-space:nowrap;">
                ${po.status === 'po_issued' ? `<button class="btn btn-ghost btn-xs" data-po-ship="${esc(po.po_no)}">Mark Shipped</button>` : ''}
                ${['po_issued', 'supplier_shipped', 'partial_received'].includes(po.status) ? `<button class="btn btn-success btn-xs" data-po-qc="${esc(po.po_no)}">QC Receive</button>` : ''}
                ${hasUnbilled ? `<button class="btn btn-amber btn-xs" data-po-match="${esc(po.po_no)}">3-Way Match</button>` : ''}
              </td>
            </tr>`;
          }).join('') || '<tr><td colspan="8" class="card-sub">No purchase orders.</td></tr>'}
        </tbody>
      </table></div>
    </section>`;
  }

  return `
    <div class="card">
      <div class="toolbar">
        <div class="seg">
          <button class="seg-btn ${state.procTab === 'pos' ? 'active' : ''}" data-proc-tab="pos">Purchase Orders (${pos.length})</button>
          <button class="seg-btn ${state.procTab === 'hgrn' ? 'active' : ''}" data-proc-tab="hgrn">Hub Receiving &amp; QC (${hgrns.length})</button>
          <button class="seg-btn ${state.procTab === 'scorecards' ? 'active' : ''}" data-proc-tab="scorecards">Supplier Scorecards</button>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="autoReplenishBtn">⚡ Auto-Replenish Low Stock</button>
          <button class="btn btn-primary btn-sm" id="newPoBtn">+ New Supplier PO</button>
        </div>
      </div>
    </div>
    ${body}
  `;
}

/* ==================== VIEW 4: WMS & TMS ==================== */
function renderWms() {
  const s = state.snap;
  const readyToDispatch = (s.orderData.rfqs || []).filter((o) => o.status === 'invoiced' && !o.doNo);

  const stockHtml = `
    <section class="card">
      <div class="card-head">
        <div class="card-title">Hub Warehouse Inventory Buckets</div>
        <span class="card-sub">Opening Voucher: ${s.openingDocNo ? lineageChip(s.openingDocNo) : '-'} · Total Stock (GL 1140): <b>${money(s.kpis.totalStockValue)}</b></span>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>SKU / Product</th><th class="num">On-Hand</th><th class="num">Reserved</th><th class="num">Quarantine</th><th class="num">Available</th><th class="num">Avg Cost</th><th class="num">Value</th><th>State</th><th>Actions</th></tr></thead>
        <tbody>
          ${s.products.map((p) => `<tr>
            <td><b class="mono">${esc(p.sku)}</b><div class="card-sub">${esc(p.name)}</div></td>
            <td class="num">${p.on_hand}</td>
            <td class="num">${p.reserved}</td>
            <td class="num" style="${p.quarantine > 0 ? 'color:var(--red);font-weight:700;' : ''}">${p.quarantine}</td>
            <td class="num"><b>${p.available}</b></td>
            <td class="num">${money(p.avg_cost)}</td>
            <td class="num">${moneyInt(p.stockValue)}</td>
            <td>${p.isLow ? '<span class="badge b-red">Low Stock</span>' : '<span class="badge b-green">OK</span>'}</td>
            <td style="white-space:nowrap;">
              <button class="btn btn-ghost btn-xs" data-stock-card="${esc(p.sku)}">Stock Card →</button>
              <button class="btn btn-ghost btn-xs" data-adj-sku="${esc(p.sku)}">± Adjust</button>
              ${p.quarantine > 0 ? `<button class="btn btn-danger btn-xs" data-quar-sku="${esc(p.sku)}">Quarantine</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-title" style="margin-bottom:8px;">Recent Stock Movements (click Ref to trace origin)</div>
      <div class="table-wrap"><table><thead><tr><th>ID</th><th>SKU</th><th>Type</th><th>Bucket</th><th class="num">Delta</th><th>Source Ref</th><th>Note</th></tr></thead>
        <tbody>${s.stockMovements.slice(0, 25).map((m) => `<tr><td class="mono">${esc(m.id)}</td><td><button class="lin-chip" data-stock-card="${esc(m.sku)}">${esc(m.sku)}</button></td><td><span class="badge b-slate">${esc(m.movement_type)}</span></td><td>${esc(m.bucket)}</td><td class="num" style="color:${m.qty_delta >= 0 ? 'var(--green-dark)' : 'var(--red)'};font-weight:700;">${m.qty_delta > 0 ? '+' : ''}${m.qty_delta}</td><td>${lineageChip(m.ref_no)}</td><td class="card-sub">${esc(m.note)}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>
  `;

  const tmsHtml = `
    ${readyToDispatch.length ? `<div class="bulk-bar"><div><b>${readyToDispatch.length} invoiced order(s) ready to dispatch &amp; route:</b> ${readyToDispatch.map((o) => lineageChip(o.id)).join(' ')}</div><div class="toolbar-group">${readyToDispatch.map((o) => `<button class="btn btn-primary btn-xs" data-quick-dispatch="${esc(o.id)}">Dispatch ${esc(o.id)}</button>`).join('')}</div></div>` : ''}
    <div class="grid-2">
      ${(s.routes || []).map((r) => `<section class="card">
        <div class="card-head">
          <div>
            <div class="card-title">${esc(r.route_no)} ${r.is_retry ? '<span class="badge b-amber">RETRY ROUTE</span>' : '<span class="badge b-blue">ZONE</span>'}</div>
            <div class="card-sub">${esc(r.zone)} · ${esc(r.driver_name)} (${esc(r.vehicle_plate)}) · ${esc(r.plan_date)}</div>
          </div>
          <span class="badge b-slate">${r.stops.length} stop(s)</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${r.stops.map((st) => `<div style="border:1px solid var(--border);border-radius:9px;padding:9px 11px;background:var(--surface-2);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <div>${lineageChip(st.do_no)} <b>${esc(st.customer_name)}</b></div>
              ${statusBadge(st.status)}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">
              ${lineageChip(st.order_id)} ${st.po_no ? lineageChip(st.po_no) : ''} ${st.inv_no ? lineageChip(st.inv_no) : ''} ${docPill('do', st.do_no)} ${st.grn_no ? docPill('grn', st.grn_no) : ''}
            </div>
            <div class="card-sub" style="margin-top:4px;">${esc(st.items_summary)} · Qty ${st.total_qty} · Attempt #${st.attempt}${st.fail_reason ? ` · <span style="color:var(--red);">${esc(st.fail_reason)}</span>` : ''}</div>
            ${st.status === 'out_for_delivery' ? `<div style="display:flex;gap:6px;margin-top:7px;">
              <button class="btn btn-success btn-xs" data-stop-pod="${esc(st.id)}">✓ POD (Auto GRN)</button>
              <button class="btn btn-danger btn-xs" data-stop-fail="${esc(st.id)}">✕ Fail &amp; Auto Re-Route</button>
            </div>` : ''}
          </div>`).join('')}
        </div>
      </section>`).join('') || '<div class="card">No delivery routes for this selection.</div>'}
    </div>
  `;

  return `
    <div class="card"><div class="seg">
      <button class="seg-btn ${state.wmsTab === 'stock' ? 'active' : ''}" data-wms-tab="stock">Hub Warehouse Stock</button>
      <button class="seg-btn ${state.wmsTab === 'tms' ? 'active' : ''}" data-wms-tab="tms">TMS Delivery Routes &amp; POD</button>
    </div></div>
    ${state.wmsTab === 'stock' ? stockHtml : tmsHtml}
  `;
}

/* ==================== VIEW 5: AR, BILLING & TREASURY (4 COMPLETE TABS) ==================== */
function renderAr() {
  const s = state.snap;
  const allReceipts = (s.payments || []).filter((p) => p.kind === 'RC');
  const cheques = allReceipts.filter((p) => !!p.cheque_no);
  const whts = (s.payments || []).filter((p) => p.wht_cert_no);
  let body = '';

  if (state.arTab === 'bn') {
    body = `<section class="card">
      <div class="card-head">
        <div class="card-title">Billing Notes (ใบวางบิล BN)</div>
        <button class="btn btn-primary btn-sm" id="createBnBtn">+ Group Billing Note (BN)</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>BN No.</th><th>Customer</th><th>Bundled Invoices (Provenance)</th><th>Due Date</th><th class="num">Total</th><th class="num">Open Balance</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${(s.billingNotes || []).map((b) => `<tr>
          <td>${lineageChip(b.bn_no)} ${docPill('bn', b.bn_no, 'A4 BN')}</td>
          <td><b>${esc(b.customer_name)}</b></td>
          <td><div style="display:flex;gap:4px;flex-wrap:wrap;">${b.invNos.map((n) => lineageChip(n)).join('')}</div></td>
          <td>${fmtDate(b.due_date)}</td>
          <td class="num">${money(b.total_amount)}</td>
          <td class="num"><b>${money(b.openBalance)}</b></td>
          <td>${statusBadge(b.status)}</td>
          <td>${b.openBalance > 0.01 ? `<button class="btn btn-success btn-xs" data-pay-bn="${esc(b.bn_no)}">Collect BN Payment</button>` : '<span class="card-sub">Settled</span>'}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="card-sub">No billing notes yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else if (state.arTab === 'receipts') {
    body = `<section class="card">
      <div class="card-title" style="margin-bottom:8px;">All Official Receipts &amp; Cashbook (RC — Cash / Transfer / QR / PDC)</div>
      <div class="table-wrap"><table>
        <thead><tr><th>RC No.</th><th>Origin Invoice</th><th>Customer</th><th>Method / Bank</th><th class="num">Gross</th><th class="num">WHT</th><th class="num">Net Cash</th><th>Status</th></tr></thead>
        <tbody>${allReceipts.map((p) => `<tr>
          <td>${lineageChip(p.no)} ${docPill('rc', p.no, 'A4 RC')}</td>
          <td>${lineageChip(p.ref_no)}</td>
          <td><b>${esc(p.party_name)}</b></td>
          <td>${esc(p.method)}<div class="card-sub">${esc(p.bank_name || '-')} ${esc(p.cheque_no || p.ref_code || '')}</div></td>
          <td class="num">${money(p.gross_amount)}</td>
          <td class="num">${p.wht_cert_no ? `${docPill('wht', p.wht_cert_no)} (${p.wht_rate}%)` : '-'}</td>
          <td class="num"><b>${money(p.net_amount)}</b></td>
          <td>${statusBadge(p.cheque_status)}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="card-sub">No receipts recorded yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else if (state.arTab === 'pdc') {
    body = `<div class="split-2">
      <section class="card">
        <div class="card-title" style="margin-bottom:8px;">Cheque Register (PDC)</div>
        <div class="table-wrap"><table><thead><tr><th>RC / Cheque</th><th>Invoice</th><th>Customer</th><th class="num">Net</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${cheques.map((p) => `<tr>
            <td>${lineageChip(p.no)}<div class="card-sub mono">${esc(p.cheque_no)} · ${esc(p.cheque_date)}</div></td>
            <td>${lineageChip(p.ref_no)}</td>
            <td>${esc(p.party_name)}</td>
            <td class="num">${money(p.net_amount)}</td>
            <td>${statusBadge(p.cheque_status)}</td>
            <td>${p.cheque_status === 'pending_clear' ? `<button class="btn btn-success btn-xs" data-chq-act="${esc(p.no)}" data-st="cleared">Clear</button> <button class="btn btn-danger btn-xs" data-chq-act="${esc(p.no)}" data-st="bounced">Bounce</button>` : '-'}</td>
          </tr>`).join('') || '<tr><td colspan="6" class="card-sub">No PDC cheques.</td></tr>'}</tbody>
        </table></div>
      </section>
      <section class="card">
        <div class="card-title" style="margin-bottom:8px;">WHT 50 ทวิ Certificates</div>
        <div class="table-wrap"><table><thead><tr><th>Receipt / Cert</th><th>Origin Doc</th><th>Party</th><th class="num">Rate</th><th class="num">WHT</th></tr></thead>
          <tbody>${whts.map((p) => `<tr>
            <td>${lineageChip(p.no)} ${docPill('wht', p.wht_cert_no)}</td>
            <td>${lineageChip(p.ref_no)}</td>
            <td>${esc(p.party_name)}</td>
            <td class="num">${p.wht_rate}%</td>
            <td class="num"><b>${money(p.wht_amount)}</b></td>
          </tr>`).join('') || '<tr><td colspan="5" class="card-sub">No WHT certificates yet.</td></tr>'}</tbody>
        </table></div>
      </section>
    </div>`;
  } else {
    body = `<div class="grid-2">
      ${s.customers.map((c) => `<section class="card" style="padding:12px 14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;"><b>${esc(c.customerName)}</b> ${statusBadge(c.status)}</div>
        <div class="card-sub">Used ${moneyInt(c.usedCredit)} / Limit ${moneyInt(c.creditLimit)} (${c.utilPct}%) · Net ${c.termsDays}d</div>
        <div class="bar-track"><div class="bar-fill ${c.utilPct >= 90 ? 'red' : c.utilPct >= 75 ? 'amber' : 'green'}" style="width:${Math.min(100, c.utilPct)}%"></div></div>
      </section>`).join('')}
    </div>
    <section class="card">
      <div class="card-head">
        <div class="card-title">Accounts Receivable (Invoices &amp; Full Document Chain)</div>
        <button class="btn btn-ghost btn-sm" id="createBnBtn">+ Group Billing Note (BN)</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>INV / Origin Chain</th><th>Customer</th><th>BN / Receipts</th><th>Due</th><th class="num">Total</th><th class="num">Balance Due</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${s.arInvoices.map((a) => `<tr>
          <td>${lineageChip(a.inv_no)} ${docPill('inv', a.inv_no, 'A4')}
            <div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:3px;">${lineageChip(a.order_id)} ${a.po_no ? lineageChip(a.po_no) : ''} ${a.do_no ? lineageChip(a.do_no) : ''} ${a.grn_no ? lineageChip(a.grn_no) : ''}</div>
          </td>
          <td><b>${esc(a.customer_name)}</b><div class="card-sub">${esc(a.dunning_stage)}</div></td>
          <td>${a.bn_no ? lineageChip(a.bn_no) : ''}<div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:3px;">${(a.receipts || []).map((r) => lineageChip(r.no)).join('')}</div></td>
          <td>${fmtDate(a.due_date)}<div class="card-sub">${esc(a.agingBucket)}</div></td>
          <td class="num">${money(a.grand_total)}</td>
          <td class="num"><b>${money(a.balance_due)}</b></td>
          <td>${statusBadge(a.status)}</td>
          <td>${a.balance_due > 0.01 ? `<button class="btn btn-success btn-xs" data-rc-inv="${esc(a.inv_no)}">Receive Payment</button>` : '<span class="card-sub">Settled</span>'}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="card-sub">No AR invoices.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  }

  return `
    <div class="card">
      <div class="toolbar">
        <div class="seg">
          <button class="seg-btn ${state.arTab === 'invoices' ? 'active' : ''}" data-ar-tab="invoices">1. AR Invoices (${s.arInvoices.length})</button>
          <button class="seg-btn ${state.arTab === 'bn' ? 'active' : ''}" data-ar-tab="bn">2. Billing Notes (${(s.billingNotes || []).length})</button>
          <button class="seg-btn ${state.arTab === 'receipts' ? 'active' : ''}" data-ar-tab="receipts">3. Official Receipts (${allReceipts.length})</button>
          <button class="seg-btn ${state.arTab === 'pdc' ? 'active' : ''}" data-ar-tab="pdc">4. PDC &amp; WHT 50 ทวิ</button>
        </div>
        <div class="toolbar-group">
          <span class="badge b-blue">Current ${moneyInt(s.aging.Current)}</span>
          <span class="badge b-amber">1-30d ${moneyInt(s.aging['1-30d'])}</span>
          <span class="badge b-red">90+d ${moneyInt(s.aging['90+d'])}</span>
          <button class="btn btn-amber btn-sm" id="runDunningBtn">Run Auto-Dunning</button>
        </div>
      </div>
    </div>
    ${body}
  `;
}

/* ==================== VIEW 6: AP & FINANCIALS ==================== */
function renderFinance() {
  const s = state.snap;
  const { trialBalance: tb, incomeStatement: pnl, balanceSheet: bs, vatWht, reconciliation: rec } = s.financials;
  const pvs = (s.payments || []).filter((p) => p.kind === 'PV');
  let body = '';

  if (state.financeTab === 'tb') {
    body = `<section class="card">
      <div class="card-head">
        <div class="card-title">Trial Balance (งบทดลอง) ${tb.isBalanced ? '<span class="badge b-green">✓ Dr = Cr Balanced</span>' : '<span class="badge b-red">UNBALANCED</span>'}</div>
        <span class="card-sub">Click any account for full T-Ledger drill-down · Total Dr ${money(tb.totalDr)} = Cr ${money(tb.totalCr)}</span>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Code</th><th>Account Name</th><th>Category</th><th class="num">Debit (Dr)</th><th class="num">Credit (Cr)</th><th class="num">Net Balance</th><th>Drill-Down</th></tr></thead>
        <tbody>${tb.rows.map((r) => `<tr><td class="mono"><b>${esc(r.code)}</b></td><td>${esc(r.name)}</td><td><span class="badge b-slate">${esc(r.category)}</span></td><td class="num">${money(r.debit)}</td><td class="num">${money(r.credit)}</td><td class="num"><b>${money(r.netBalance)}</b></td><td><button class="btn btn-ghost btn-xs" data-gl-acct="${esc(r.code)}">Ledger →</button></td></tr>`).join('')}</tbody>
        <tfoot><tr style="background:var(--surface-2);font-weight:800;"><td colspan="3">TOTAL</td><td class="num">${money(tb.totalDr)}</td><td class="num">${money(tb.totalCr)}</td><td class="num">${money(tb.totalDr - tb.totalCr)}</td><td></td></tr></tfoot>
      </table></div>
    </section>`;
  } else if (state.financeTab === 'recon') {
    body = `<section class="card">
      <div class="card-head">
        <div>
          <div class="card-title">Sub-Ledger ↔ GL Control Account Reconciliation ${rec.allReconciled ? '<span class="badge b-green">✓ 100% Reconciled</span>' : '<span class="badge b-red">VARIANCE</span>'}</div>
          <div class="card-sub">Click any GL account to open its T-Ledger · GRNI 2112 accrued: <b>${money(rec.grniAccruedBalance)}</b></div>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>GL Code</th><th>Control Account</th><th class="num">Sub-Ledger</th><th class="num">GL Control</th><th class="num">Difference</th><th>Status</th><th>Inspect</th></tr></thead>
        <tbody>${rec.rows.map((r) => `<tr>
          <td class="mono"><b>${esc(r.code)}</b></td><td>${esc(r.name)}</td><td class="num">${money(r.subledger)}</td><td class="num">${money(r.gl)}</td>
          <td class="num" style="font-weight:700;color:${r.reconciled ? 'var(--green-dark)' : 'var(--red)'};">${money(r.diff)}</td>
          <td>${r.reconciled ? '<span class="badge b-green">✓ Match</span>' : '<span class="badge b-red">Mismatch</span>'}</td>
          <td><button class="btn btn-ghost btn-xs" data-gl-acct="${esc(r.code)}">T-Ledger →</button></td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  } else if (state.financeTab === 'pnl') {
    body = `<section class="card" style="max-width:640px;">
      <div class="card-title" style="margin-bottom:12px;">Income Statement (งบกำไรขาดทุน P&amp;L)</div>
      <table><tbody>
        <tr><td>Product Sales Revenue (4100)</td><td class="num">${money(pnl.salesGross)}</td></tr>
        <tr><td>Service &amp; Repair Revenue (4120)</td><td class="num">${money(pnl.serviceRevenue || 0)}</td></tr>
        <tr><td>Less: Sales Returns &amp; CN (4110)</td><td class="num" style="color:var(--red);">-${money(pnl.salesReturns)}</td></tr>
        <tr style="font-weight:800;background:var(--surface-2);"><td>Net Sales Revenue</td><td class="num">${money(pnl.netSales)}</td></tr>
        <tr><td>Less: Cost of Goods Sold (5100)</td><td class="num">-${money(pnl.cogs)}</td></tr>
        <tr style="font-weight:800;background:var(--blue-soft);color:var(--blue-dark);"><td>Gross Profit (${pnl.grossMarginPct}%)</td><td class="num">${money(pnl.grossProfit)}</td></tr>
        <tr><td>Less: Shrinkage / QC Variance (5200)</td><td class="num">-${money(pnl.scrapExpense)}</td></tr>
        <tr style="font-weight:800;background:var(--green-soft);color:var(--green-dark);font-size:14px;"><td>Net Income</td><td class="num">${money(pnl.netIncome)}</td></tr>
      </tbody></table>
    </section>`;
  } else if (state.financeTab === 'bs') {
    body = `<section class="card">
      <div class="card-head">
        <div class="card-title">Balance Sheet (งบแสดงฐานะการเงิน) ${bs.isBalanced ? '<span class="badge b-green">✓ A = L + E</span>' : '<span class="badge b-red">UNBALANCED</span>'}</div>
        <span class="card-sub">Assets ${money(bs.totalAssets)} = L+E ${money(bs.totalLiabilitiesAndEquity)}</span>
      </div>
      <div class="split-2">
        <div><h4>Assets</h4><table><tbody>
          ${bs.assets.map((a) => `<tr><td><button class="lin-chip" data-gl-acct="${esc(a.code)}">${esc(a.code)}</button> ${esc(a.name)}</td><td class="num">${money(a.balance)}</td></tr>`).join('')}
          <tr style="font-weight:800;background:var(--blue-soft);"><td>Total Assets</td><td class="num">${money(bs.totalAssets)}</td></tr>
        </tbody></table></div>
        <div><h4>Liabilities &amp; Equity</h4><table><tbody>
          ${bs.liabilities.map((l) => `<tr><td><button class="lin-chip" data-gl-acct="${esc(l.code)}">${esc(l.code)}</button> ${esc(l.name)}</td><td class="num">${money(l.balance)}</td></tr>`).join('')}
          ${bs.equity.map((e) => `<tr><td><button class="lin-chip" data-gl-acct="${esc(e.code)}">${esc(e.code)}</button> ${esc(e.name)}</td><td class="num">${money(e.balance)}</td></tr>`).join('')}
          <tr><td>Current Period Net Income</td><td class="num">${money(bs.currentNetIncome)}</td></tr>
          <tr style="font-weight:800;background:var(--green-soft);"><td>Total Liabilities &amp; Equity</td><td class="num">${money(bs.totalLiabilitiesAndEquity)}</td></tr>
        </tbody></table></div>
      </div>
    </section>`;
  } else if (state.financeTab === 'tax') {
    body = `<div class="kpi-grid">
      <div class="kpi"><div class="kpi-lbl">Output VAT 7% (2130)</div><div class="kpi-val">${money(vatWht.outputVat)}</div><div class="kpi-meta">ภาษีขาย</div></div>
      <div class="kpi green"><div class="kpi-lbl">Input VAT 7% (1150)</div><div class="kpi-val">${money(vatWht.inputVat)}</div><div class="kpi-meta">ภาษีซื้อ</div></div>
      <div class="kpi amber"><div class="kpi-lbl">Net VAT ภ.พ.30</div><div class="kpi-val">${money(vatWht.netVatPayable)}</div><div class="kpi-meta">Payable / (Refundable)</div></div>
      <div class="kpi"><div class="kpi-lbl">WHT 50 ทวิ (Recv / Pay)</div><div class="kpi-val">${money(vatWht.whtReceivable)}</div><div class="kpi-meta">Payable ภ.ง.ด.53: ${money(vatWht.whtPayable)}</div></div>
    </div>
    <section class="card">
      <div class="card-title" style="margin-bottom:8px;">Accounting Periods (Close / Lock)</div>
      <div class="table-wrap"><table><thead><tr><th>Period (YYYYMM)</th><th>Status</th><th>Note</th><th>Action</th></tr></thead>
        <tbody>${s.periods.map((p) => `<tr><td class="mono"><b>${esc(p.ym)}</b></td><td>${statusBadge(p.status)}</td><td class="card-sub">${esc(p.note)}</td><td><button class="btn btn-ghost btn-xs" data-period-toggle="${esc(p.ym)}" data-next="${p.status === 'OPEN' ? 'CLOSED' : 'OPEN'}">${p.status === 'OPEN' ? 'Lock Period' : 'Reopen'}</button></td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  } else if (state.financeTab === 'ap') {
    body = `<section class="card">
      <div class="card-title" style="margin-bottom:8px;">Accounts Payable Bills (AP — full PR → PO → HGRN provenance)</div>
      <div class="table-wrap"><table><thead><tr><th>AP Bill / Docs</th><th>Origin Chain</th><th>Supplier</th><th>Vendor INV</th><th class="num">Total</th><th class="num">Balance</th><th>Status</th><th>Pay</th></tr></thead>
        <tbody>${s.apBills.map((b) => `<tr>
          <td>${lineageChip(b.ap_no)} ${docPill('ap', b.ap_no, 'A4')} <div style="margin-top:3px;display:flex;gap:3px;flex-wrap:wrap;">${(b.pvs || []).map((pv) => docPill('pv', pv.no)).join('')}</div></td>
          <td><div style="display:flex;gap:3px;flex-wrap:wrap;">${b.pr_no ? lineageChip(b.pr_no) : ''} ${lineageChip(b.po_no)} ${lineageChip(b.hgrn_no)}</div>${b.linked_order_id ? `<div style="margin-top:2px;">${lineageChip(b.linked_order_id)}</div>` : `<div class="card-sub">${esc(b.trigger_source || '')}</div>`}</td>
          <td><b>${esc(b.supplier_name)}</b></td>
          <td class="mono">${esc(b.vendor_inv_no)}</td>
          <td class="num">${money(b.grand_total)}</td>
          <td class="num"><b>${money(b.balance_due)}</b></td>
          <td>${statusBadge(b.status)}</td>
          <td>${b.balance_due > 0.01 ? `<button class="btn btn-primary btn-xs" data-pv-ap="${esc(b.ap_no)}">Pay (PV)</button>` : '<span class="card-sub">Paid</span>'}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="card-sub">No AP bills.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-title" style="margin-bottom:8px;">Payment Vouchers Register (PV ใบสำคัญจ่าย — ${pvs.length})</div>
      <div class="table-wrap"><table><thead><tr><th>PV No.</th><th>Paid AP Bill</th><th>Supplier</th><th>Method</th><th class="num">Gross</th><th class="num">WHT</th><th class="num">Net Paid</th></tr></thead>
        <tbody>${pvs.map((pv) => `<tr>
          <td>${lineageChip(pv.no)} ${docPill('pv', pv.no, 'A4 PV')}</td>
          <td>${lineageChip(pv.ref_no)}</td>
          <td><b>${esc(pv.party_name)}</b></td>
          <td>${esc(pv.method)}<div class="card-sub">${esc(pv.bank_name || '')} ${esc(pv.ref_code || '')}</div></td>
          <td class="num">${money(pv.gross_amount)}</td>
          <td class="num">${pv.wht_cert_no ? docPill('wht', pv.wht_cert_no) : '-'}</td>
          <td class="num"><b>${money(pv.net_amount)}</b></td>
        </tr>`).join('') || '<tr><td colspan="7" class="card-sub">No supplier payments yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else {
    body = `<section class="card">
      <div class="card-title" style="margin-bottom:8px;">General Ledger Journal Entries (click Source Ref to trace lineage)</div>
      <div class="table-wrap"><table><thead><tr><th>Journal</th><th>Source Ref</th><th>Memo</th><th>Lines (Dr / Cr)</th><th class="num">Total</th></tr></thead>
        <tbody>${s.journals.map((j) => `<tr><td class="mono"><b>${esc(j.jrn_no)}</b><div class="card-sub">${fmtDate(j.created_at)}</div></td><td><span class="badge b-slate">${esc(j.source_module)}</span><div style="margin-top:3px;">${lineageChip(j.ref_no)}</div></td><td>${esc(j.memo)}</td><td style="font-size:11px;">${j.lines.map((l) => `<div><button class="lin-chip" data-gl-acct="${esc(l.account_code)}">${esc(l.account_code)}</button> ${l.dr > 0 ? `<b style="color:var(--blue-dark);">Dr ${money(l.dr)}</b>` : `<span style="color:var(--green-dark);">Cr ${money(l.cr)}</span>`}</div>`).join('')}</td><td class="num"><b>${money(j.total_dr)}</b></td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  }

  return `
    <div class="card"><div class="seg">
      <button class="seg-btn ${state.financeTab === 'tb' ? 'active' : ''}" data-fin-tab="tb">Trial Balance</button>
      <button class="seg-btn ${state.financeTab === 'recon' ? 'active' : ''}" data-fin-tab="recon">Sub-Ledger Recon ${rec.allReconciled ? '✓' : '!'}</button>
      <button class="seg-btn ${state.financeTab === 'pnl' ? 'active' : ''}" data-fin-tab="pnl">P&amp;L</button>
      <button class="seg-btn ${state.financeTab === 'bs' ? 'active' : ''}" data-fin-tab="bs">Balance Sheet</button>
      <button class="seg-btn ${state.financeTab === 'tax' ? 'active' : ''}" data-fin-tab="tax">VAT ภ.พ.30 &amp; Lock</button>
      <button class="seg-btn ${state.financeTab === 'ap' ? 'active' : ''}" data-fin-tab="ap">AP &amp; PV (${s.apBills.length})</button>
      <button class="seg-btn ${state.financeTab === 'journal' ? 'active' : ''}" data-fin-tab="journal">GL Journal</button>
    </div></div>
    ${body}
  `;
}

/* ==================== VIEW 7: FIELD SERVICE DESK (FSM), FLEET PM & TELEMETRY ==================== */
function openNewServiceCaseDrawer(prefill = {}) {
  const s = state.snap;
  const custOpts = s.customers.map((c) => ({ value: c.customerId, label: c.customerName }));
  const devOpts = [{ value: '', label: 'None / General' }, ...s.devices.map((d) => ({ value: d.device_id, label: `${d.device_id} · ${d.printer_model}` }))];
  const typeOpts = [
    { value: 'PRINTER_REPAIR', label: 'Printer Repair (งานซ่อมเครื่อง)' },
    { value: 'PRINTHEAD_PM', label: 'Printhead PM (บำรุงรักษาหัวพิมพ์)' },
    { value: 'WARRANTY_CHECK', label: 'Warranty Check (ตรวจเช็คประกัน)' },
    { value: 'INSTALL_CALIBRATE', label: 'Installation / Calibration' },
    { value: 'QC_VENDOR_CLAIM', label: 'QC Vendor Claim (เคลมผู้ขาย)' },
  ];
  const techOpts = [{ value: '', label: 'Unassigned (Queue)' }, ...(s.serviceTechs || []).map((t) => ({ value: t, label: t }))];
  let warrantyCov = prefill.warrantyCovered ?? false;

  openDrawer(
    'New Field Service Case (SRV)',
    'Create repair, PM, installation, or warranty job with SLA & technician dispatch',
    `<div class="form-grid">
      <div class="field"><label>Customer</label>${selectHtml('nsCust', custOpts, prefill.customerId || custOpts[0]?.value)}</div>
      <div class="field"><label>Case Type</label>${selectHtml('nsType', typeOpts, prefill.type || 'PRINTER_REPAIR')}</div>
      <div class="field"><label>Printer Device</label>${selectHtml('nsDev', devOpts, prefill.deviceId || '')}</div>
      <div class="field"><label>Priority (SLA)</label>${selectHtml('nsPri', [{ value: 'high', label: 'High (24h SLA)' }, { value: 'normal', label: 'Normal (72h SLA)' }], prefill.priority || 'high')}</div>
      <div class="field"><label>Assign Technician</label>${selectHtml('nsTech', techOpts, techOpts[1]?.value || '')}</div>
      <div class="field"><label>Visit Mode</label>${selectHtml('nsVisit', [{ value: 'onsite', label: 'On-Site Visit' }, { value: 'remote', label: 'Remote Support' }, { value: 'depot', label: 'Depot / Workshop' }], 'onsite')}</div>
      <div class="field full"><div class="rule-item"><div><b>Warranty / MA Covered</b><span>Turn OFF to bill Labor Fee &amp; Spare Parts (GL 4120)</span></div><button type="button" class="switch ${warrantyCov ? 'on' : ''}" id="swNsWar"></button></div></div>
      <div class="field full"><label>Estimated Labor Fee (฿)</label>${numberFieldHtml('nsLabor', warrantyCov ? 0 : 1200, { min: 0, step: 100 })}</div>
      <div class="field full"><label>Reported Issue / Summary</label><textarea id="nsSum" placeholder="Describe symptom, faded barcode, calibration drift, etc.">${esc(prefill.summary || '')}</textarea></div>
    </div>
    <button class="btn btn-primary" id="saveNsBtn">Create Service Case (SRV)</button>`,
    (body) => {
      body.querySelector('#swNsWar').addEventListener('click', (e) => { warrantyCov = !warrantyCov; e.currentTarget.classList.toggle('on', warrantyCov); });
      body.querySelector('#saveNsBtn').addEventListener('click', async () => {
        try {
          const customerId = body.querySelector('[data-csel="nsCust"]').dataset.value;
          const custName = s.customers.find((c) => c.customerId === customerId)?.customerName || customerId;
          const deviceId = body.querySelector('[data-csel="nsDev"]').dataset.value;
          const r = await api('/api/v2/service/ticket', 'POST', {
            customerId,
            customerName: custName,
            refDocNo: deviceId || 'MANUAL',
            deviceId,
            type: body.querySelector('[data-csel="nsType"]').dataset.value,
            priority: body.querySelector('[data-csel="nsPri"]').dataset.value,
            assignedTech: body.querySelector('[data-csel="nsTech"]').dataset.value,
            visitMode: body.querySelector('[data-csel="nsVisit"]').dataset.value,
            warrantyCovered: warrantyCov,
            laborFee: warrantyCov ? 0 : Number(body.querySelector('#nsLabor').value),
            summary: body.querySelector('#nsSum').value || 'Field service job requested',
          });
          toast(`Created ${r.ticket.ticket_no}`, 'ok');
          closeDrawer();
          await loadData();
          openServiceCaseDrawer(r.ticket.ticket_no);
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openRmaDrawer(prefill = {}) {
  const s = state.snap;
  const eligible = s.orderData.rfqs.filter((o) => o.invNo);
  if (!eligible.length) { toast('No invoiced orders for RMA', 'err'); return; }
  const defOrd = eligible.find((o) => o.id === prefill.orderId) || eligible[0];
  openDrawer('File RMA Reverse Logistics', 'Returns stock to Quarantine (1145) + issues CN or Replacement',
    `<div class="field"><label>Order</label>${selectHtml('rmaOrd', eligible.map((o) => ({ value: o.id, label: `${o.id} · ${o.customerName}` })), defOrd.id)}</div>
     <div class="field"><label>SKU</label>${selectHtml('rmaSku', s.products.map((p) => ({ value: p.sku, label: p.sku })), prefill.sku || defOrd.sku)}</div>
     <div class="form-grid">
       <div class="field"><label>Qty</label>${numberFieldHtml('rmaQty', prefill.qty || 2, { min: 1, step: 1 })}</div>
       <div class="field"><label>Resolution</label>${selectHtml('rmaAct', [{ value: 'CN', label: 'Credit Note (CN)' }, { value: 'REPLACEMENT_DO', label: 'Free Replacement Order' }], 'CN')}</div>
     </div>
     <div class="field"><label>Defect Reason</label><input class="input" id="rmaReason" value="Adhesive edge lifting / scan fail" /></div>
     <button class="btn btn-danger" id="saveRmaBtn">Process RMA</button>`,
    (body) => body.querySelector('#saveRmaBtn').addEventListener('click', async () => {
      try { const r = await api('/api/v2/service/rma', 'POST', { orderId: body.querySelector('[data-csel="rmaOrd"]').dataset.value, sku: body.querySelector('[data-csel="rmaSku"]').dataset.value, qty: Number(body.querySelector('#rmaQty').value), action: body.querySelector('[data-csel="rmaAct"]').dataset.value, reason: body.querySelector('#rmaReason').value }); toast(`RMA ${r.ticket.ticket_no} → ${r.resolutionDocNo}`, 'ok'); closeDrawer(); await loadData(); }
      catch (err) { toast(err.message, 'err'); }
    }),
  );
}

function openServiceCaseDrawer(ticketNo) {
  const s = state.snap;
  const t = (s.serviceTickets || []).find((x) => x.ticket_no === ticketNo);
  if (!t) return;
  let warrantyCov = !!t.warranty_covered;
  const techOpts = [{ value: '', label: 'Unassigned' }, ...(s.serviceTechs || []).map((x) => ({ value: x, label: x }))];
  const stageOpts = [
    { value: 'open', label: 'Open' },
    { value: 'assigned', label: 'Assigned' },
    { value: 'diagnosing', label: 'Diagnosing' },
    { value: 'waiting_parts', label: 'Waiting Parts' },
  ];
  const prodOpts = s.products.map((p) => ({ value: p.sku, label: `${p.sku} · ${p.name}`, meta: `Avail ${p.available}` }));
  const defPartSku = s.products.find((p) => p.sku === 'PH-203DPI-STD')?.sku || s.products[0]?.sku;

  const isAssigned = !!t.assigned_tech || ['assigned', 'diagnosing', 'waiting_parts', 'resolved'].includes(t.status);
  const isDiag = ['diagnosing', 'waiting_parts', 'resolved'].includes(t.status) || !!t.diagnosis || (t.parts || []).length > 0;
  const isBilledOrAct = !!t.service_inv_no || !!t.resolution_doc_no || t.status === 'resolved';
  const isClosed = t.status === 'resolved';
  const steps = [
    ['1. Open', true],
    ['2. Assigned', isAssigned],
    ['3. Diagnosing', isDiag],
    ['4. Action / Bill', isBilledOrAct],
    ['5. Closed', isClosed],
  ];
  const activeIdx = steps.findIndex(([, done]) => !done);
  const stepperHtml = `<div class="stepper-5">${steps.map(([lbl, done], idx) => `<div class="step-item ${done ? 'done' : idx === activeIdx ? 'curr' : ''}">${done ? '✓ ' : ''}${lbl}</div>`).join('')}</div>`;

  const estSub = warrantyCov ? 0 : Math.round((Number(t.labor_fee || 0) + Number(t.parts_bill_total || 0)) * 100) / 100;
  const partsRows = (t.parts || []).map((p) => `<tr>
    <td><b class="mono">${esc(p.sku)}</b><div class="card-sub">${esc(p.item_name)}</div></td>
    <td class="num">${p.qty}</td>
    <td>${p.billable ? '<span class="badge b-amber">Billable</span>' : '<span class="badge b-green">Warranty</span>'}</td>
    <td class="num">${money(p.qty * p.unit_cost)}</td>
    <td class="num"><b>${p.billable ? money(p.qty * p.unit_price) : '฿0.00'}</b></td>
  </tr>`).join('');

  const html = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
        ${statusBadge(t.status)}
        <span class="badge b-indigo">${esc(t.type)}</span>
        ${t.slaBreached ? '<span class="badge b-red">SLA BREACHED</span>' : `<span class="badge b-slate">SLA ${fmtDate(t.sla_due_at)}</span>`}
      </div>
      <div style="display:flex;gap:5px;">
        ${lineageChip(t.ticket_no, 'Lineage')}
        ${docPill('srv', t.ticket_no, 'A4 Job Sheet')}
        ${t.service_inv_no ? docPill('inv', t.service_inv_no, 'A4 INV') : ''}
      </div>
    </div>
    ${stepperHtml}
    <div class="card" style="background:var(--surface-2);box-shadow:none;padding:9px 12px;">
      <div><b>${esc(t.customer_name)}</b> ${t.device_id ? `· <span class="mono">${esc(t.device_id)}</span>` : ''} ${t.ref_doc_no ? `· Origin: ${lineageChip(t.ref_doc_no)}` : ''}</div>
      <div class="card-sub" style="margin-top:2px;">${esc(t.summary)}</div>
    </div>

    <div class="fsm-section">
      <div class="fsm-section-title"><span>1. Dispatch, Diagnosis &amp; Coverage</span></div>
      <div class="form-grid">
        <div class="field"><label>Assigned Technician</label>${selectHtml('scTech', techOpts, t.assigned_tech || '')}</div>
        <div class="field"><label>Visit Mode</label>${selectHtml('scVisit', [{ value: 'onsite', label: 'On-Site Visit' }, { value: 'remote', label: 'Remote Support' }, { value: 'depot', label: 'Depot / Workshop' }], t.visit_mode || 'remote')}</div>
        <div class="field"><label>Workflow Stage</label>${selectHtml('scStage', stageOpts, t.status === 'resolved' ? 'diagnosing' : t.status)}</div>
        <div class="field"><label>Labor Fee (฿)</label>${numberFieldHtml('scLabor', t.labor_fee || 0, { min: 0, step: 100 })}</div>
        <div class="field full"><div class="rule-item"><div><b>Warranty / MA Covered</b><span>${warrantyCov ? 'Free under warranty / MA contract' : 'Out-of-warranty — billable to customer (GL 4120)'}</span></div><button type="button" class="switch ${warrantyCov ? 'on' : ''}" id="swScWar" ${t.service_inv_no ? 'disabled' : ''}></button></div></div>
        <div class="field full"><label>Technician Diagnosis</label><textarea id="scDiag" placeholder="Record fault analysis & recommended repair">${esc(t.diagnosis || '')}</textarea></div>
      </div>
      ${t.status !== 'resolved' ? `<button class="btn btn-primary btn-sm" id="saveScBtn" style="align-self:flex-start;">Save Dispatch &amp; Diagnosis</button>` : ''}
    </div>

    <div class="fsm-section">
      <div class="fsm-section-title"><span>2. Spare Parts Issue (Hub WMS → GL 5100/1140)</span><span class="card-sub">COGS: ${money(t.parts_cost_total || 0)}</span></div>
      <div class="table-wrap"><table><thead><tr><th>Part</th><th class="num">Qty</th><th>Type</th><th class="num">COGS</th><th class="num">Bill</th></tr></thead>
        <tbody>${partsRows || '<tr><td colspan="5" class="card-sub">No spare parts issued yet.</td></tr>'}</tbody>
      </table></div>
      ${t.status !== 'resolved' ? `<div style="display:grid;grid-template-columns:1fr 104px auto;gap:6px;align-items:center;">
        ${selectHtml('scPartSku', prodOpts, defPartSku)}
        ${numberFieldHtml('scPartQty', 1, { min: 1, step: 1 })}
        <button class="btn btn-ghost btn-sm" id="issuePartBtn">Issue Part</button>
      </div>` : ''}
    </div>

    <div class="fsm-section">
      <div class="fsm-section-title"><span>3. Billing, RMA &amp; Case Closure</span><span>Billable Est: <b>${money(estSub)}</b> + VAT</span></div>
      <div style="display:flex;gap:7px;flex-wrap:wrap;">
        ${!t.warranty_covered && !t.service_inv_no && estSub > 0 && t.status !== 'resolved' ? `<button class="btn btn-amber btn-sm" id="billScBtn">Issue Service Tax Invoice (INV · GL 4120)</button>` : ''}
        ${t.service_inv_no ? `<span class="badge b-green">Billed: ${esc(t.service_inv_no)}</span>` : ''}
        ${t.type === 'WARRANTY_CHECK' && t.order_id ? `<button class="btn btn-danger btn-xs" id="escRmaBtn">Escalate to RMA Return</button>` : ''}
      </div>
      ${t.status !== 'resolved' ? `
        <div class="form-grid">
          <div class="field"><label>Customer Sign-Off</label><input class="input" id="scSign" value="${esc(t.customer_signoff || 'Authorized Receiver')}" /></div>
          <div class="field"><label>Resolution Summary</label><input class="input" id="scRes" value="${esc(t.resolution || 'Verified print quality & calibrated')}" /></div>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;">
          ${t.device_id ? `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="scResetPm" ${t.type === 'PRINTHEAD_PM' ? 'checked' : ''} /> Reset Printer PM Meter (${esc(t.device_id)})</label>` : ''}
          ${t.type === 'QC_VENDOR_CLAIM' && t.sku && t.qty > 0 ? `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="scRetQuar" /> Return ${t.qty} defective ${esc(t.sku)} to vendor (Quarantine 1145 → GRNI 2112)</label>` : ''}
        </div>
        <button class="btn btn-success btn-sm" id="closeScBtn" style="align-self:flex-start;">✓ Complete &amp; Close Service Case</button>
      ` : `<div class="card-sub">✓ Closed ${fmtDate(t.resolved_at)} · Signed by <b>${esc(t.customer_signoff)}</b> · ${esc(t.resolution)}</div>`}
    </div>

    <div>
      <div class="card-sub" style="font-weight:700;margin-bottom:6px;">CASE ACTIVITY TIMELINE</div>
      <div class="timeline">
        ${(t.logs || []).map((l) => `<div class="tl-item"><b>${esc(l.stage)}</b> · ${esc(l.note)}<div class="tl-meta">${fmtDate(l.created_at)} ${fmtTime(l.created_at)} · ${esc(l.actor)}</div></div>`).join('') || '<div class="card-sub">No activity yet.</div>'}
      </div>
    </div>
  `;

  openDrawer(`Service Workbench · ${t.ticket_no}`, `${t.customer_name} · ${t.type}`, html, (body) => {
    body.querySelector('#swScWar')?.addEventListener('click', (e) => {
      if (t.service_inv_no) return;
      warrantyCov = !warrantyCov;
      e.currentTarget.classList.toggle('on', warrantyCov);
    });
    body.querySelector('#saveScBtn')?.addEventListener('click', async () => {
      try {
        await api(`/api/v2/service/${encodeURIComponent(t.ticket_no)}/update`, 'POST', {
          assignedTech: body.querySelector('[data-csel="scTech"]').dataset.value,
          visitMode: body.querySelector('[data-csel="scVisit"]').dataset.value,
          status: body.querySelector('[data-csel="scStage"]').dataset.value,
          laborFee: Number(body.querySelector('#scLabor').value),
          warrantyCovered: warrantyCov,
          diagnosis: body.querySelector('#scDiag').value,
        });
        toast(`Saved updates to ${t.ticket_no}`, 'ok');
        await loadData();
        openServiceCaseDrawer(t.ticket_no);
      } catch (err) { toast(err.message, 'err'); }
    });
    body.querySelector('#issuePartBtn')?.addEventListener('click', async () => {
      try {
        const sku = body.querySelector('[data-csel="scPartSku"]').dataset.value;
        const qty = Number(body.querySelector('#scPartQty').value);
        await api(`/api/v2/service/${encodeURIComponent(t.ticket_no)}/parts`, 'POST', { sku, qty });
        toast(`Issued ${sku} × ${qty} from Hub WMS`, 'ok');
        await loadData();
        openServiceCaseDrawer(t.ticket_no);
      } catch (err) { toast(err.message, 'err'); }
    });
    body.querySelector('#billScBtn')?.addEventListener('click', async () => {
      try {
        const r = await api(`/api/v2/service/${encodeURIComponent(t.ticket_no)}/invoice`, 'POST', {});
        toast(`Issued Service Invoice ${r.invNo} (GL 4120)`, 'ok');
        await loadData();
        openServiceCaseDrawer(t.ticket_no);
      } catch (err) { toast(err.message, 'err'); }
    });
    body.querySelector('#escRmaBtn')?.addEventListener('click', () => {
      openRmaDrawer({ orderId: t.order_id, sku: t.sku, qty: t.qty || 1 });
    });
    body.querySelector('#closeScBtn')?.addEventListener('click', async () => {
      try {
        await api(`/api/v2/service/${encodeURIComponent(t.ticket_no)}/complete`, 'POST', {
          customerSignoff: body.querySelector('#scSign').value,
          resolution: body.querySelector('#scRes').value,
          resetPm: !!body.querySelector('#scResetPm')?.checked,
          returnVendorQuarantine: !!body.querySelector('#scRetQuar')?.checked,
        });
        toast(`Closed Service Case ${t.ticket_no}`, 'ok');
        closeDrawer();
        await loadData();
      } catch (err) { toast(err.message, 'err'); }
    });
  });
}

function renderService() {
  const s = state.snap;
  const maxDay = Math.max(1, ...(s.printStats.daily || []).map((d) => d.count));
  const rawEvents = s.rawEvents || s.printStats.events || [];
  const tickets = s.serviceTickets || [];
  const openCount = tickets.filter((t) => t.status !== 'resolved').length;
  const diagWait = tickets.filter((t) => ['diagnosing', 'waiting_parts'].includes(t.status)).length;
  const slaBad = tickets.filter((t) => t.slaBreached).length;
  const srvRev = s.financials?.incomeStatement?.serviceRevenue || 0;
  let body = '';

  if (state.serviceTab === 'fleet') {
    body = `<section class="card">
      <div class="card-head">
        <div>
          <div class="card-title">Customer Printer Fleet &amp; Printhead PM</div>
          <div class="card-sub">Open a field repair/PM case directly from any printer or reset its PM meter</div>
        </div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Device ID / Model</th><th>Customer</th><th class="num">Total Printed</th><th class="num">Since Last PM</th><th>Wear</th><th>Actions</th></tr></thead>
        <tbody>${s.devices.map((d) => {
          const sincePm = Math.max(0, Math.round(d.printed_meters_total - d.last_pm_meters));
          const pct = Math.min(100, Math.round((sincePm / d.pm_interval_meters) * 100));
          const cust = s.customers.find((c) => c.customerId === d.customer_id);
          return `<tr>
            <td><b class="mono">${esc(d.device_id)}</b><div class="card-sub">${esc(d.printer_model)} · ${d.dpi} DPI</div></td>
            <td><b>${esc(cust?.customerName || d.customer_id)}</b></td>
            <td class="num">${Math.round(d.printed_meters_total).toLocaleString()} m</td>
            <td class="num">${sincePm.toLocaleString()} / ${d.pm_interval_meters.toLocaleString()} m</td>
            <td style="width:110px;"><div class="bar-track"><div class="bar-fill ${pct >= 90 ? 'red' : pct >= 65 ? 'amber' : 'green'}" style="width:${pct}%"></div></div></td>
            <td style="white-space:nowrap;">
              <button class="btn btn-primary btn-xs" data-open-dev-case="${esc(d.device_id)}">+ Repair / PM</button>
              <button class="btn btn-ghost btn-xs" data-pm-reset="${esc(d.device_id)}">✓ PM Reset</button>
            </td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="card-sub">No printer devices reported yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else if (state.serviceTab === 'telemetry') {
    body = `<section class="card">
      <div class="card-head">
        <div>
          <div class="card-title">Customer Roll Depletion Forecasts &amp; Auto-RFQ Triggers</div>
          <div class="card-sub">Calculated automatically from incoming activeLABEL print events (EV-...)</div>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Customer</th><th>SKU / Media</th><th class="num">Labels Printed</th><th class="num">Daily Burn</th><th class="num">Est. Rolls Left</th><th class="num">Threshold</th><th>Triggered Auto-RFQ</th><th>Action</th></tr></thead>
        <tbody>${s.forecasts.map((f) => `<tr>
          <td><b>${esc(f.customerName)}</b></td>
          <td><b class="mono">${esc(f.sku)}</b><div class="card-sub">${esc(f.productName)}</div></td>
          <td class="num">${Number(f.printed_labels_total).toLocaleString()}</td>
          <td class="num">${Number(f.daily_burn_labels).toLocaleString()}/d</td>
          <td class="num"><b>${Number(f.est_rolls_on_hand).toFixed(1)}</b> rolls${f.daysLeft != null ? `<div class="card-sub">~${f.daysLeft.toFixed(1)} days</div>` : ''}</td>
          <td class="num">${Number(f.auto_rfq_threshold).toFixed(1)}</td>
          <td>${f.last_auto_order_id ? lineageChip(f.last_auto_order_id) : '<span class="card-sub">None yet</span>'}</td>
          <td><button class="btn btn-primary btn-xs" data-fc-reorder="${esc(f.customer_id)}:${esc(f.sku)}">+ Reorder RFQ</button></td>
        </tr>`).join('') || '<tr><td colspan="8" class="card-sub">No forecasts yet.</td></tr>'}</tbody>
      </table></div>
    </section>
    <div class="split-2">
      <section class="card">
        <div class="card-title" style="margin-bottom:8px;">Raw Print Telemetry Events (EV-...)</div>
        <div class="table-wrap"><table>
          <thead><tr><th>Event ID</th><th>Customer / Device</th><th>Spec</th><th class="num">Copies</th></tr></thead>
          <tbody>${rawEvents.map((ev) => `<tr>
            <td>${lineageChip(ev.event_id, ev.event_id, 'origin')}</td>
            <td><b>${esc(ev.customer_name)}</b><div class="card-sub">${esc(ev.device_id)} · ${esc(ev.printer_model)}</div></td>
            <td>${ev.width_mm}×${ev.height_mm} mm<div class="card-sub">${esc(ev.media_type)} · ${ev.dpi} DPI</div></td>
            <td class="num"><b>${Number(ev.copies).toLocaleString()}</b></td>
          </tr>`).join('') || '<tr><td colspan="4" class="card-sub">No events yet.</td></tr>'}</tbody>
        </table></div>
      </section>
      <section class="card">
        <div class="card-title" style="margin-bottom:6px;">14-Day Print Volume Trend</div>
        <div class="mini-chart">${(s.printStats.daily || []).map((d) => `<div class="mini-bar" title="${esc(d.date)}: ${d.count.toLocaleString()} labels"><span style="height:${Math.round((d.count / maxDay) * 100)}%"></span></div>`).join('')}</div>
        <div class="card-sub" style="margin-top:8px;">Privacy allowlist enforced — zero barcodes, text payloads, serials, EPC/TID, images, or internal IPs stored.</div>
      </section>
    </div>`;
  } else {
    const stages = [
      ['open', 'Open'],
      ['assigned', 'Assigned'],
      ['diagnosing', 'Diagnosing'],
      ['waiting_parts', 'Waiting Parts'],
      ['resolved', 'Closed'],
    ];
    const deskBody = state.serviceLayout === 'kanban'
      ? `<div class="kanban-5">${stages.map(([st, lbl]) => {
          const col = tickets.filter((t) => t.status === st);
          return `<div class="k-col">
            <div class="k-head"><span>${lbl}</span><span class="badge b-slate">${col.length}</span></div>
            ${col.map((t) => `<div class="k-card" data-open-srv="${esc(t.ticket_no)}">
              <div style="display:flex;justify-content:space-between;gap:4px;"><b class="mono">${esc(t.ticket_no)}</b><span class="badge b-indigo">${esc(t.type)}</span></div>
              <div style="font-weight:700;font-size:12px;">${esc(t.customer_name)}</div>
              <div class="card-sub">${esc(t.device_id || t.ref_doc_no || '-')} · ${esc(t.assigned_tech || 'Unassigned')}</div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                <span class="card-sub">${(t.parts || []).length} part(s)${t.service_inv_no ? ` · ${esc(t.service_inv_no)}` : ''}</span>
                <span style="color:var(--blue-dark);font-weight:700;font-size:11px;">Open →</span>
              </div>
            </div>`).join('')}
          </div>`;
        }).join('')}</div>`
      : `<div class="table-wrap"><table>
          <thead><tr><th>Case / Docs</th><th>Type &amp; Priority</th><th>Customer / Device / Origin</th><th>Technician / SLA</th><th>Parts / Billing</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${tickets.map((t) => `<tr>
            <td style="white-space:nowrap;">${lineageChip(t.ticket_no)}<div style="display:flex;gap:3px;margin-top:3px;">${docPill('srv', t.ticket_no, 'Job Sheet')}${t.service_inv_no ? docPill('inv', t.service_inv_no) : ''}</div></td>
            <td><span class="badge b-indigo">${esc(t.type)}</span><div class="card-sub">${esc(t.priority)} · ${esc(t.visit_mode)}</div></td>
            <td><b>${esc(t.customer_name)}</b><div class="card-sub">${t.device_id ? `<span class="mono">${esc(t.device_id)}</span> · ` : ''}${t.ref_doc_no ? lineageChip(t.ref_doc_no) : ''}</div></td>
            <td>${t.assigned_tech ? `<b>${esc(t.assigned_tech)}</b>` : '<span class="badge b-amber">Unassigned</span>'}<div class="card-sub">${t.slaBreached ? '<span style="color:var(--red);font-weight:700;">SLA Breached</span>' : `Due ${fmtDate(t.sla_due_at)}`}</div></td>
            <td>${(t.parts || []).length} part(s)<div class="card-sub">${t.warranty_covered ? 'Warranty Covered' : `Bill: ${money(Number(t.labor_fee || 0) + Number(t.parts_bill_total || 0))}`}</div></td>
            <td>${statusBadge(t.status)}</td>
            <td style="white-space:nowrap;"><button class="btn btn-primary btn-xs" data-open-srv="${esc(t.ticket_no)}">Manage Case →</button></td>
          </tr>`).join('') || '<tr><td colspan="7" class="card-sub">No service cases yet.</td></tr>'}</tbody>
        </table></div>`;

    body = `<section class="card">
      <div class="toolbar" style="margin-bottom:12px;">
        <div class="toolbar-group">
          <button class="btn btn-primary btn-sm" id="newSrvBtn">+ New Service Case</button>
          <button class="btn btn-danger btn-sm" id="newRmaBtn">+ File RMA Return</button>
        </div>
        <div class="seg">
          <button class="seg-btn ${state.serviceLayout === 'list' ? 'active' : ''}" data-srv-layout="list">List View</button>
          <button class="seg-btn ${state.serviceLayout === 'kanban' ? 'active' : ''}" data-srv-layout="kanban">Kanban Board</button>
        </div>
      </div>
      ${deskBody}
    </section>`;
  }

  return `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-lbl">Open Service Cases</div><div class="kpi-val">${openCount}</div><div class="kpi-meta">${tickets.length} total · ${diagWait} in repair/parts</div></div>
      <div class="kpi ${slaBad > 0 ? 'red' : 'green'}"><div class="kpi-lbl">SLA Status</div><div class="kpi-val">${slaBad} Breached</div><div class="kpi-meta">24h High / 72h Normal SLA</div></div>
      <div class="kpi green"><div class="kpi-lbl">Service Revenue (4120)</div><div class="kpi-val">${moneyInt(srvRev)}</div><div class="kpi-meta">Out-of-warranty repairs &amp; parts</div></div>
      <div class="kpi"><div class="kpi-lbl">Customer Printers</div><div class="kpi-val">${s.devices.length}</div><div class="kpi-meta">${Number(s.printStats.totalLabels || 0).toLocaleString()} labels · ${s.forecasts.length} forecasts</div></div>
    </div>
    <div class="card"><div class="seg">
      <button class="seg-btn ${state.serviceTab === 'desk' ? 'active' : ''}" data-srv-tab="desk">1. Service Desk &amp; FSM (${tickets.length})</button>
      <button class="seg-btn ${state.serviceTab === 'fleet' ? 'active' : ''}" data-srv-tab="fleet">2. Printer Fleet &amp; PM (${s.devices.length})</button>
      <button class="seg-btn ${state.serviceTab === 'telemetry' ? 'active' : ''}" data-srv-tab="telemetry">3. Telemetry &amp; Forecasts (${rawEvents.length})</button>
    </div></div>
    ${body}
  `;
}

/* ==================== VIEW 8: MASTER DATA & RULES (FULL CRUD) ==================== */
function renderMaster() {
  const s = state.snap;
  let content = '';

  if (state.masterTab === 'rules') {
    content = `<section class="card">
      <div class="card-head">
        <div>
          <div class="card-title">12 Autonomous Policy Rules</div>
          <div class="card-sub">Toggle individual zero-touch automations in SQLite config</div>
        </div>
        <div class="seg">
          <button class="seg-btn ${s.automation.mode === 'auto' ? 'active' : ''}" data-mode="auto">Full Auto</button>
          <button class="seg-btn ${s.automation.mode === 'hybrid' ? 'active' : ''}" data-mode="hybrid">Hybrid</button>
          <button class="seg-btn ${s.automation.mode === 'manual' ? 'active' : ''}" data-mode="manual">Manual</button>
        </div>
      </div>
      <div class="rule-grid">
        ${RULE_LABELS.map(([key, title, desc]) => {
          const on = !!s.automation.rules[key];
          return `<div class="rule-item"><div><b>${esc(title)}</b><span>${esc(desc)}</span></div><button class="switch ${on ? 'on' : ''}" data-rule-toggle="${key}" data-next="${on ? '0' : '1'}" aria-label="${esc(title)}"></button></div>`;
        }).join('')}
      </div>
    </section>`;
  } else if (state.masterTab === 'customers') {
    content = `<section class="card">
      <div class="card-head"><div class="card-title">Customers &amp; Credit Policies</div><button class="btn btn-primary btn-xs" id="addCustBtn">+ Add Customer</button></div>
      <div class="table-wrap"><table><thead><tr><th>ID</th><th>Name / Tax ID</th><th>Zone / Tier</th><th class="num">Credit Limit</th><th class="num">Terms</th><th>Auto-Accept QT</th><th>Status</th><th>Edit</th></tr></thead>
        <tbody>${s.customers.map((c) => `<tr><td class="mono">${esc(c.customerId)}</td><td><b>${esc(c.customerName)}</b><div class="card-sub">${esc(c.taxId)}</div></td><td>${esc(c.zone)} · <span class="badge b-blue">${esc(c.tier)}</span></td><td class="num">${moneyInt(c.creditLimit)}</td><td class="num">Net ${c.termsDays}d</td><td>${c.autoAcceptQt ? '<span class="badge b-green">YES</span>' : '<span class="badge b-slate">NO</span>'}</td><td>${statusBadge(c.status)}</td><td><button class="btn btn-ghost btn-xs" data-edit-cust="${esc(c.customerId)}">Edit</button></td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  } else if (state.masterTab === 'suppliers') {
    content = `<section class="card">
      <div class="card-head"><div class="card-title">Suppliers</div><button class="btn btn-primary btn-xs" id="addSupBtn">+ Add Supplier</button></div>
      <div class="table-wrap"><table><thead><tr><th>ID</th><th>Name</th><th>Tax ID</th><th class="num">Lead Time</th><th class="num">Terms</th><th class="num">On-Time</th><th class="num">QC Pass</th><th>Edit</th></tr></thead>
        <tbody>${s.suppliers.map((sup) => `<tr><td class="mono">${esc(sup.id)}</td><td><b>${esc(sup.name)}</b></td><td class="mono">${esc(sup.tax_id)}</td><td class="num">${sup.lead_time_days}d</td><td class="num">Net ${sup.terms_days}d</td><td class="num">${sup.onTimePct}%</td><td class="num">${sup.qcPassPct}%</td><td><button class="btn btn-ghost btn-xs" data-edit-sup="${esc(sup.id)}">Edit</button></td></tr>`).join('')}</tbody>
      </table></div></section>`;
  } else if (state.masterTab === 'products') {
    content = `<section class="card">
      <div class="card-head"><div class="card-title">Products &amp; Volume Tier Pricing</div><button class="btn btn-primary btn-xs" id="addProdBtn">+ Add SKU</button></div>
      <div class="table-wrap"><table><thead><tr><th>SKU</th><th>Name</th><th class="num">Cost</th><th class="num">Base</th><th class="num">Tier 1</th><th class="num">Tier 2</th><th class="num">ROP</th><th>Edit</th></tr></thead>
        <tbody>${s.products.map((p) => `<tr><td class="mono"><b>${esc(p.sku)}</b></td><td>${esc(p.name)}</td><td class="num">${money(p.std_cost)}</td><td class="num">${money(p.base_price)}</td><td class="num">${p.tier1_qty}+ @ ${money(p.tier1_price)}</td><td class="num">${p.tier2_qty}+ @ ${money(p.tier2_price)}</td><td class="num">${p.reorder_point}</td><td><button class="btn btn-ghost btn-xs" data-edit-prod="${esc(p.sku)}">Edit</button></td></tr>`).join('')}</tbody>
      </table></div></section>`;
  } else if (state.masterTab === 'fleet') {
    content = `<section class="card">
      <div class="card-head"><div class="card-title">Fleet Drivers &amp; Delivery Zones</div><button class="btn btn-primary btn-xs" id="addFleetBtn">+ Add Driver</button></div>
      <div class="table-wrap"><table><thead><tr><th>ID</th><th>Zone</th><th>Driver</th><th>Plate</th><th class="num">Capacity</th><th>Edit</th></tr></thead>
        <tbody>${s.fleet.map((f) => `<tr><td class="mono">${esc(f.id)}</td><td><span class="badge b-blue">${esc(f.zone)}</span></td><td><b>${esc(f.driver_name)}</b></td><td class="mono">${esc(f.vehicle_plate)}</td><td class="num">${f.capacity_rolls} rolls</td><td><button class="btn btn-ghost btn-xs" data-edit-fleet="${esc(f.id)}">Edit</button></td></tr>`).join('')}</tbody>
      </table></div></section>`;
  } else {
    content = `<section class="card">
      <div class="card-head"><div class="card-title">Chart of Accounts (Thai B2B Label ERP)</div><button class="btn btn-primary btn-xs" id="addCoaBtn">+ Add Account</button></div>
      <div class="table-wrap"><table><thead><tr><th>Code</th><th>Account Name</th><th>Category</th><th>Normal Side</th><th>Edit</th></tr></thead>
        <tbody>${s.coa.map((a) => `<tr><td class="mono"><b>${esc(a.code)}</b></td><td>${esc(a.name)}</td><td><span class="badge b-slate">${esc(a.category)}</span></td><td>${esc(a.normal_side)}</td><td><button class="btn btn-ghost btn-xs" data-edit-coa="${esc(a.code)}">Edit</button></td></tr>`).join('')}</tbody>
      </table></div></section>`;
  }

  return `
    <div class="card"><div class="seg">
      <button class="seg-btn ${state.masterTab === 'customers' ? 'active' : ''}" data-master-tab="customers">Customers</button>
      <button class="seg-btn ${state.masterTab === 'suppliers' ? 'active' : ''}" data-master-tab="suppliers">Suppliers</button>
      <button class="seg-btn ${state.masterTab === 'products' ? 'active' : ''}" data-master-tab="products">Products &amp; Tiers</button>
      <button class="seg-btn ${state.masterTab === 'fleet' ? 'active' : ''}" data-master-tab="fleet">Fleet &amp; Zones</button>
      <button class="seg-btn ${state.masterTab === 'coa' ? 'active' : ''}" data-master-tab="coa">Chart of Accounts</button>
      <button class="seg-btn ${state.masterTab === 'rules' ? 'active' : ''}" data-master-tab="rules">⚡ 12 Auto Rules</button>
    </div></div>
    ${content}
  `;
}

/* ==================== MASTER CRUD DRAWERS ==================== */
function openCustomerDrawer(existing = null) {
  let autoAccept = !!existing?.autoAcceptQt;
  let creditHold = !!existing?.creditHold;
  openDrawer(
    existing ? `Edit Customer · ${existing.customerId}` : 'Add Customer',
    'Credit limit, terms, tier & auto-accept policy',
    `<div class="form-grid">
      <div class="field"><label>Customer ID</label><input class="input" id="cId" value="${esc(existing?.customerId || '')}" ${existing ? 'readonly' : ''} placeholder="new-corp" /></div>
      <div class="field"><label>Name</label><input class="input" id="cName" value="${esc(existing?.customerName || '')}" placeholder="New Corp Ltd." /></div>
      <div class="field"><label>Tax ID</label><input class="input" id="cTax" value="${esc(existing?.taxId || '')}" placeholder="0105560000000" /></div>
      <div class="field"><label>Zone</label>${selectHtml('cZone', ['BKK-Central', 'BKK-East', 'CNX-North', 'EEC-Rayong'].map((z) => ({ value: z, label: z })), existing?.zone || 'BKK-Central')}</div>
      <div class="field"><label>Credit Limit (฿)</label>${numberFieldHtml('cLimit', existing?.creditLimit ?? 100000, { min: 0, step: 5000 })}</div>
      <div class="field"><label>Terms (Days)</label>${numberFieldHtml('cTerms', existing?.termsDays ?? 30, { min: 0, max: 180, step: 15 })}</div>
      <div class="field full"><label>Tier</label>${selectHtml('cTier', ['STANDARD', 'VIP', 'ENTERPRISE'].map((t) => ({ value: t, label: t })), existing?.tier || 'STANDARD')}</div>
      <div class="field full"><div class="rule-item"><div><b>Auto-Accept Quotation</b><span>Automatically issue PO in Full Auto mode</span></div><button type="button" class="switch ${autoAccept ? 'on' : ''}" id="swAutoAccept"></button></div></div>
      <div class="field full"><div class="rule-item"><div><b>Credit Hold</b><span>Block new PO confirmations pending manager override</span></div><button type="button" class="switch ${creditHold ? 'on' : ''}" id="swCreditHold"></button></div></div>
    </div>
    <button class="btn btn-primary" id="saveCustBtn">Save Customer</button>`,
    (body) => {
      body.querySelector('#swAutoAccept').addEventListener('click', (e) => { autoAccept = !autoAccept; e.currentTarget.classList.toggle('on', autoAccept); });
      body.querySelector('#swCreditHold').addEventListener('click', (e) => { creditHold = !creditHold; e.currentTarget.classList.toggle('on', creditHold); });
      body.querySelector('#saveCustBtn').addEventListener('click', async () => {
        try {
          await api('/api/v2/master/customer', 'POST', {
            id: body.querySelector('#cId').value, name: body.querySelector('#cName').value, taxId: body.querySelector('#cTax').value,
            zone: body.querySelector('[data-csel="cZone"]').dataset.value, creditLimit: Number(body.querySelector('#cLimit').value),
            termsDays: Number(body.querySelector('#cTerms').value), tier: body.querySelector('[data-csel="cTier"]').dataset.value,
            autoAcceptQt: autoAccept, creditHold,
          });
          toast('Customer saved', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openSupplierDrawer(existing = null) {
  openDrawer(
    existing ? `Edit Supplier · ${existing.id}` : 'Add Supplier',
    'Vendor lead time & payment terms',
    `<div class="form-grid">
      <div class="field"><label>Supplier ID</label><input class="input" id="sId" value="${esc(existing?.id || '')}" ${existing ? 'readonly' : ''} placeholder="sup-new" /></div>
      <div class="field"><label>Name</label><input class="input" id="sName" value="${esc(existing?.name || '')}" placeholder="Supplier Co." /></div>
      <div class="field full"><label>Tax ID</label><input class="input" id="sTax" value="${esc(existing?.tax_id || '')}" placeholder="0105559000000" /></div>
      <div class="field"><label>Lead Time (Days)</label>${numberFieldHtml('sLead', existing?.lead_time_days ?? 3, { min: 1, max: 90, step: 1 })}</div>
      <div class="field"><label>Terms (Days)</label>${numberFieldHtml('sTerms', existing?.terms_days ?? 30, { min: 0, max: 180, step: 15 })}</div>
    </div>
    <button class="btn btn-primary" id="saveSupBtn">Save Supplier</button>`,
    (body) => {
      body.querySelector('#saveSupBtn').addEventListener('click', async () => {
        try {
          await api('/api/v2/master/supplier', 'POST', { id: body.querySelector('#sId').value, name: body.querySelector('#sName').value, taxId: body.querySelector('#sTax').value, leadTimeDays: Number(body.querySelector('#sLead').value), termsDays: Number(body.querySelector('#sTerms').value) });
          toast('Supplier saved', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openProductDrawer(existing = null) {
  const s = state.snap;
  const supOpts = s.suppliers.map((x) => ({ value: x.id, label: x.name }));
  openDrawer(
    existing ? `Edit SKU · ${existing.sku}` : 'Add Product SKU',
    existing ? 'Stock quantities are controlled via Adjust / HGRN / DO' : 'Initial On-Hand posts balanced opening GL (1140 / 3100)',
    `<div class="form-grid">
      <div class="field"><label>SKU</label><input class="input" id="pSku" value="${esc(existing?.sku || '')}" ${existing ? 'readonly' : ''} placeholder="LBL-80x50-DT" /></div>
      <div class="field"><label>Category</label>${selectHtml('pCat', ['LABEL', 'RIBBON', 'RFID', 'PRINTHEAD'].map((c) => ({ value: c, label: c })), existing?.category || 'LABEL')}</div>
      <div class="field full"><label>Name</label><input class="input" id="pName" value="${esc(existing?.name || '')}" placeholder="Direct Thermal 80×50 mm" /></div>
      <div class="field full"><label>Default Supplier</label>${selectHtml('pSup', supOpts, existing?.supplier_id || supOpts[0]?.value)}</div>
      <div class="field"><label>Std Cost (฿)</label>${numberFieldHtml('pCost', existing?.std_cost ?? 100, { min: 1, step: 5 })}</div>
      <div class="field"><label>Base Price (฿)</label>${numberFieldHtml('pPrice', existing?.base_price ?? 150, { min: 1, step: 5 })}</div>
      <div class="field"><label>Tier 1 Qty</label>${numberFieldHtml('pT1q', existing?.tier1_qty ?? 10, { min: 1, step: 5 })}</div>
      <div class="field"><label>Tier 1 Price</label>${numberFieldHtml('pT1p', existing?.tier1_price ?? 140, { min: 1, step: 5 })}</div>
      <div class="field"><label>Tier 2 Qty</label>${numberFieldHtml('pT2q', existing?.tier2_qty ?? 30, { min: 1, step: 5 })}</div>
      <div class="field"><label>Tier 2 Price</label>${numberFieldHtml('pT2p', existing?.tier2_price ?? 130, { min: 1, step: 5 })}</div>
      <div class="field"><label>Reorder Point</label>${numberFieldHtml('pRop', existing?.reorder_point ?? 20, { min: 0, step: 5 })}</div>
      <div class="field"><label>Reorder Qty</label>${numberFieldHtml('pRoq', existing?.reorder_qty ?? 50, { min: 1, step: 10 })}</div>
      ${!existing ? `<div class="field full"><label>Initial On-Hand Qty</label>${numberFieldHtml('pInit', 0, { min: 0, step: 10 })}</div>` : ''}
    </div>
    <button class="btn btn-primary" id="saveProdBtn">Save Product</button>`,
    (body) => {
      body.querySelector('#saveProdBtn').addEventListener('click', async () => {
        try {
          await api('/api/v2/master/product', 'POST', {
            sku: body.querySelector('#pSku').value, name: body.querySelector('#pName').value,
            category: body.querySelector('[data-csel="pCat"]').dataset.value, supplierId: body.querySelector('[data-csel="pSup"]').dataset.value,
            stdCost: Number(body.querySelector('#pCost').value), basePrice: Number(body.querySelector('#pPrice').value),
            tier1Qty: Number(body.querySelector('#pT1q').value), tier1Price: Number(body.querySelector('#pT1p').value),
            tier2Qty: Number(body.querySelector('#pT2q').value), tier2Price: Number(body.querySelector('#pT2p').value),
            reorderPoint: Number(body.querySelector('#pRop').value), reorderQty: Number(body.querySelector('#pRoq').value),
            onHand: existing ? 0 : Number(body.querySelector('#pInit')?.value || 0),
          });
          toast('Product saved', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openFleetDrawer(existing = null) {
  openDrawer(
    existing ? `Edit Driver · ${existing.id}` : 'Add Fleet Driver',
    'Assign delivery zone & vehicle capacity',
    `<div class="form-grid">
      <div class="field"><label>Driver ID</label><input class="input" id="fId" value="${esc(existing?.id || '')}" ${existing ? 'readonly' : ''} placeholder="drv-bkk-w" /></div>
      <div class="field"><label>Zone</label>${selectHtml('fZone', ['BKK-Central', 'BKK-East', 'CNX-North', 'EEC-Rayong', 'BKK-West'].map((z) => ({ value: z, label: z })), existing?.zone || 'BKK-Central')}</div>
      <div class="field"><label>Driver Name</label><input class="input" id="fName" value="${esc(existing?.driver_name || '')}" placeholder="Anucha S." /></div>
      <div class="field"><label>Vehicle Plate</label><input class="input" id="fPlate" value="${esc(existing?.vehicle_plate || '')}" placeholder="1กข-9999" /></div>
      <div class="field full"><label>Capacity (Rolls)</label>${numberFieldHtml('fCap', existing?.capacity_rolls ?? 200, { min: 10, step: 50 })}</div>
    </div>
    <button class="btn btn-primary" id="saveFleetBtn">Save Driver</button>`,
    (body) => {
      body.querySelector('#saveFleetBtn').addEventListener('click', async () => {
        try {
          await api('/api/v2/master/fleet', 'POST', { id: body.querySelector('#fId').value, zone: body.querySelector('[data-csel="fZone"]').dataset.value, driverName: body.querySelector('#fName').value, vehiclePlate: body.querySelector('#fPlate').value, capacityRolls: Number(body.querySelector('#fCap').value) });
          toast('Fleet driver saved', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

function openCoaDrawer(existing = null) {
  openDrawer(
    existing ? `Edit GL Account · ${existing.code}` : 'Add GL Account',
    'Thai B2B Chart of Accounts',
    `<div class="form-grid">
      <div class="field"><label>Account Code</label><input class="input" id="aCode" value="${esc(existing?.code || '')}" ${existing ? 'readonly' : ''} placeholder="5300" /></div>
      <div class="field"><label>Normal Side</label>${selectHtml('aSide', [{ value: 'DR', label: 'Debit (DR)' }, { value: 'CR', label: 'Credit (CR)' }], existing?.normal_side || 'DR')}</div>
      <div class="field full"><label>Account Name</label><input class="input" id="aName" value="${esc(existing?.name || '')}" placeholder="Delivery Fuel Expense (ค่าน้ำมันขนส่ง)" /></div>
      <div class="field full"><label>Category</label>${selectHtml('aCat', ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((c) => ({ value: c, label: c })), existing?.category || 'EXPENSE')}</div>
    </div>
    <button class="btn btn-primary" id="saveCoaBtn">Save GL Account</button>`,
    (body) => {
      body.querySelector('#saveCoaBtn').addEventListener('click', async () => {
        try {
          await api('/api/v2/master/account', 'POST', { code: body.querySelector('#aCode').value, name: body.querySelector('#aName').value, category: body.querySelector('[data-csel="aCat"]').dataset.value, normalSide: body.querySelector('[data-csel="aSide"]').dataset.value });
          toast('GL account saved', 'ok'); closeDrawer(); await loadData();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  );
}

/* ==================== VIEW: STUDIO PLANS & ACCOUNTS ==================== */
const STUDIO_FEATURE_META = [
  ['batchPrint', 'Batch Print (CSV / Excel)'],
  ['aiDesigner', 'AI Label Designer'],
  ['rfidEncode', 'RFID EPC Encoding'],
  ['companyTemplates', 'Company Template Library (Team)'],
  ['multiAcross', 'Multi-Across Layout (2–4/row)'],
  ['serialization', 'Serialization & Last Counter'],
];

function renderStudioAdminView() {
  const adm = state.studioAdmin || { plans: [], orgs: [], users: [], pendingUpgradeCount: 0 };
  const plans = adm.plans || [];
  const orgs = adm.orgs || [];
  const freeCount = orgs.filter((o) => o.planCode === 'FREE').length;
  const paidCount = orgs.filter((o) => o.planCode !== 'FREE').length;
  const upgCount = Number(adm.pendingUpgradeCount || 0);

  const tabBar = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <div class="seg">
        <button class="seg-btn ${state.studioTab === 'accounts' ? 'active' : ''}" data-studio-tab="accounts">Customer Accounts (${orgs.length})</button>
        <button class="seg-btn ${state.studioTab === 'plans' ? 'active' : ''}" data-studio-tab="plans">Package Plans (${plans.length})</button>
      </div>
      <div style="display:flex;gap:8px;">
        ${state.studioTab === 'plans' ? `<button class="btn btn-primary btn-sm" id="addStudioPlanBtn">+ New Package</button>` : ''}
      </div>
    </div>
  `;

  const kpiStrip = `
    <div class="kpi-grid" style="margin-bottom:16px;">
      <div class="kpi-card">
        <div class="kpi-lbl">Total Accounts</div>
        <div class="kpi-val">${orgs.length}</div>
        <div class="kpi-sub">${(adm.users || []).length} registered users</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-lbl">Free Tier</div>
        <div class="kpi-val">${freeCount}</div>
        <div class="kpi-sub">Single-user starter accounts</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-lbl">Paid Tiers (Pro / Team)</div>
        <div class="kpi-val" style="color:var(--green-dark,#4F8F2B);">${paidCount}</div>
        <div class="kpi-sub">Active upgraded orgs</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-lbl">Upgrade Requests</div>
        <div class="kpi-val" style="color:${upgCount > 0 ? '#D97706' : 'inherit'};">${upgCount}</div>
        <div class="kpi-sub">Awaiting admin review</div>
      </div>
    </div>
  `;

  if (state.studioTab === 'plans') {
    const planCards = plans
      .map((p) => {
        const featList = STUDIO_FEATURE_META.map(([k, lbl]) => {
          const on = Boolean(p.features?.[k]);
          return `<div style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:4px 0;border-bottom:1px dashed var(--line,#e2e8f0);">
            <span>${esc(lbl)}</span>
            <span class="badge ${on ? 'b-green' : 'b-slate'}">${on ? 'ON' : 'OFF'}</span>
          </div>`;
        }).join('');
        return `<div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div>
              <div style="display:flex;align-items:center;gap:6px;">
                <b style="font-size:15px;">${esc(p.name)}</b>
                <span class="badge ${p.code === 'FREE' ? 'b-slate' : p.code === 'PRO' ? 'b-blue' : 'b-green'}">${esc(p.code)}</span>
              </div>
              <div class="card-sub" style="margin-top:2px;">${esc(p.description || '')}</div>
            </div>
            <button class="btn btn-ghost btn-sm" data-edit-plan="${esc(p.code)}">Edit</button>
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;background:#f8fafc;border-radius:10px;padding:10px 12px;">
            <div><b style="font-size:18px;">${p.priceThb > 0 ? moneyInt(p.priceThb) : '฿0'}</b> <span class="card-sub">/ month</span></div>
            <div style="font-size:12px;text-align:right;">
              <div><b>${p.maxLabels === -1 ? 'Unlimited' : `${p.maxLabels} labels`}</b></div>
              <div class="card-sub">up to ${p.maxUsers} user${p.maxUsers > 1 ? 's' : ''}</div>
            </div>
          </div>
          <div>${featList}</div>
        </div>`;
      })
      .join('');
    return `${tabBar}<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px;">${planCards}</div>`;
  }

  const rows = orgs.length
    ? orgs
        .map((o) => {
          const maxTxt = o.maxLabels === -1 ? '∞' : String(o.maxLabels);
          const pct = o.maxLabels > 0 ? Math.min(100, Math.round((o.usedLabels / o.maxLabels) * 100)) : 0;
          const barColor = pct >= 100 ? '#DC2626' : pct >= 80 ? '#D97706' : '#008CD2';
          const quotaHtml = `
            <div style="min-width:110px;">
              <div style="font-size:12.5px;font-weight:600;">${o.usedLabels} / ${maxTxt} ${o.maxLabelsOverride !== null ? '<span class="badge b-indigo" style="font-size:10px;padding:1px 5px;">OVR</span>' : ''}</div>
              ${o.maxLabels > 0 ? `<div style="height:5px;border-radius:99px;background:#e2e8f0;margin-top:4px;overflow:hidden;"><div style="width:${pct}%;height:100%;background:${barColor};"></div></div>` : ''}
            </div>`;
          const reqHtml = o.upgradeRequestedPlan
            ? `<span class="badge b-amber">Req → ${esc(o.upgradeRequestedPlan)}</span>${o.upgradeNote ? `<div class="card-sub" style="margin-top:2px;max-width:170px;white-space:normal;">${esc(o.upgradeNote)}</div>` : ''}`
            : '<span class="card-sub">—</span>';
          return `<tr>
            <td><b>${esc(o.name)}</b><div class="card-sub mono">${esc(o.id)}${o.customerId ? ` · ${esc(o.customerId)}` : ''}</div></td>
            <td>${esc(o.ownerName)}<div class="card-sub">${esc(o.ownerEmail)}</div></td>
            <td><span class="badge ${o.planCode === 'FREE' ? 'b-slate' : o.planCode === 'PRO' ? 'b-blue' : 'b-green'}">${esc(o.planName || o.planCode)}</span></td>
            <td>${quotaHtml}</td>
            <td>
              <span class="badge ${o.status === 'ACTIVE' ? 'b-green' : o.status === 'PENDING_DELETE' ? 'b-amber' : 'b-red'}">${esc(o.status)}</span>
              ${o.status === 'PENDING_DELETE' && o.purgeDaysRemaining !== null ? `<div class="card-sub" style="margin-top:2px;color:#92400e;">Backup: ${o.purgeDaysRemaining}d left</div>` : ''}
            </td>
            <td>${reqHtml}</td>
            <td style="text-align:right;"><button class="btn btn-primary btn-sm" data-manage-org="${esc(o.id)}">Manage</button></td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">No registered Studio accounts yet. Register from activeLABEL Studio (port 4174).</td></tr>`;

  return `${tabBar}${kpiStrip}
    <div class="card table-card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Company / Org</th><th>Owner</th><th>Package</th><th>Label Quota</th><th>Status</th><th>Upgrade Request</th><th style="text-align:right;">Action</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function openStudioOrgDrawer(org) {
  if (!org) return;
  const plans = state.studioAdmin?.plans || [];
  const planOpts = plans.map((p) => ({ value: p.code, label: `${p.name} (${p.maxLabels === -1 ? 'Unlimited' : `${p.maxLabels} labels`})` }));
  const ovr = org.featuresOverride || {};
  const featHtml = STUDIO_FEATURE_META.map(([k, lbl]) => {
    const mode = typeof ovr[k] === 'boolean' ? (ovr[k] ? 'on' : 'off') : 'inherit';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--line,#e2e8f0);">
      <span style="font-size:13px;">${esc(lbl)}</span>
      <div style="width:180px;flex-shrink:0;">${selectHtml(`ov_${k}`, [{ value: 'inherit', label: 'Plan Default' }, { value: 'on', label: 'Force ON' }, { value: 'off', label: 'Force OFF' }], mode)}</div>
    </div>`;
  }).join('');

  openDrawer(
    `Manage Studio Account · ${org.name}`,
    `${org.ownerEmail} · Used ${org.usedLabels} / ${org.maxLabels === -1 ? '∞' : org.maxLabels} labels`,
    `<div class="form-grid">
      ${org.upgradeRequestedPlan ? `<div class="field full" style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:10px 12px;">
        <div style="font-weight:600;color:#92400e;">Upgrade Requested → ${esc(org.upgradeRequestedPlan)}</div>
        ${org.upgradeNote ? `<div style="font-size:12px;color:#78350f;margin-top:2px;">${esc(org.upgradeNote)}</div>` : ''}
      </div>` : ''}
      <div class="field full"><label>Package Plan</label>${selectHtml('soPlan', planOpts, org.planCode)}</div>
      <div class="field"><label>Account Status</label>${selectHtml('soStatus', [{ value: 'ACTIVE', label: 'ACTIVE' }, { value: 'SUSPENDED', label: 'SUSPENDED' }], org.status)}</div>
      <div class="field"><label>Max Labels Override <span class="card-sub">(blank = plan, -1 = ∞)</span></label><input class="input" id="soMaxOvr" type="number" step="1" placeholder="Plan default" value="${org.maxLabelsOverride !== null && org.maxLabelsOverride !== undefined ? esc(org.maxLabelsOverride) : ''}" /></div>
      <div class="field full"><label>Per-Account Feature Overrides</label><div>${featHtml}</div></div>
      ${org.upgradeRequestedPlan ? `<div class="field full"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="soClearUpg" checked /> Approve &amp; clear pending upgrade request</label></div>` : ''}
    </div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center;">
      <button class="btn btn-primary" id="saveStudioOrgBtn">Save Changes</button>
      <button type="button" class="btn btn-ghost btn-sm" id="issueResetCodeBtn">Generate 6-Digit Reset Code</button>
    </div>
    <div id="resetCodeBox" style="display:none;margin-top:10px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:10px 12px;font-size:13px;"></div>`,
    (body) => {
      body.querySelector('#issueResetCodeBtn')?.addEventListener('click', async () => {
        try {
          const users = state.studioAdmin?.users || [];
          const owner = users.find((u) => u.orgId === org.id && u.role === 'owner') || users.find((u) => u.orgId === org.id);
          if (!owner) { toast('No user found for this organization', 'err'); return; }
          const r = await api(`/api/v2/studio/admin/users/${encodeURIComponent(owner.id)}/reset-code`, 'POST', {});
          const box = body.querySelector('#resetCodeBox');
          box.style.display = 'block';
          box.innerHTML = `One-time code for <b>${esc(r.email)}</b>: <code style="font-size:16px;font-weight:800;letter-spacing:0.14em;color:#0369a1;">${esc(r.resetCode)}</code><div class="card-sub" style="margin-top:3px;">Valid for 15 minutes · Share securely with the customer</div>`;
          toast('Reset code generated', 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      });
      body.querySelector('#saveStudioOrgBtn').addEventListener('click', async () => {
        try {
          const featuresOverride = {};
          for (const [k] of STUDIO_FEATURE_META) {
            const mode = body.querySelector(`[data-csel="ov_${k}"]`)?.dataset.value;
            if (mode === 'on') featuresOverride[k] = true;
            else if (mode === 'off') featuresOverride[k] = false;
          }
          const maxRaw = body.querySelector('#soMaxOvr').value.trim();
          await api(`/api/v2/studio/admin/orgs/${encodeURIComponent(org.id)}`, 'POST', {
            planCode: body.querySelector('[data-csel="soPlan"]').dataset.value,
            status: body.querySelector('[data-csel="soStatus"]').dataset.value,
            maxLabelsOverride: maxRaw === '' ? null : Number(maxRaw),
            featuresOverride,
            clearUpgradeRequest: Boolean(body.querySelector('#soClearUpg')?.checked),
          });
          toast(`Updated ${org.name}`, 'ok');
          closeDrawer();
          await loadData();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    },
  );
}

function openStudioPlanDrawer(existing = null) {
  const feats = existing?.features || { batchPrint: false, aiDesigner: false, rfidEncode: false, companyTemplates: false, multiAcross: true, serialization: true };
  const checks = STUDIO_FEATURE_META.map(([k, lbl]) => `
    <label class="check-row" style="cursor:pointer;">
      <span>${esc(lbl)}</span>
      <input type="checkbox" data-pf="${esc(k)}" ${feats[k] ? 'checked' : ''} />
    </label>
  `).join('');

  openDrawer(
    existing ? `Edit Package · ${existing.code}` : 'Create Package Plan',
    'Changes apply immediately to all Studio accounts on this plan',
    `<div class="form-grid">
      <div class="field"><label>Plan Code</label><input class="input" id="spCode" value="${esc(existing?.code || '')}" ${existing ? 'readonly' : ''} placeholder="STARTER" /></div>
      <div class="field"><label>Display Name</label><input class="input" id="spName" value="${esc(existing?.name || '')}" placeholder="Starter" /></div>
      <div class="field"><label>Price (฿ / month)</label>${numberFieldHtml('spPrice', existing?.priceThb ?? 0, { min: 0, step: 50 })}</div>
      <div class="field"><label>Max Labels (-1 = ∞)</label>${numberFieldHtml('spMaxLabels', existing?.maxLabels ?? 10, { min: -1, step: 5 })}</div>
      <div class="field"><label>Max Users (Team)</label>${numberFieldHtml('spMaxUsers', existing?.maxUsers ?? 1, { min: 1, step: 1 })}</div>
      <div class="field"><label>Status</label>${selectHtml('spActive', [{ value: '1', label: 'Active' }, { value: '0', label: 'Hidden' }], existing?.active === false ? '0' : '1')}</div>
      <div class="field full"><label>Description</label><input class="input" id="spDesc" value="${esc(existing?.description || '')}" placeholder="Short summary shown in Upgrade dialog" /></div>
      <div class="field full"><label>Feature Flags</label><div style="display:flex;flex-direction:column;gap:6px;">${checks}</div></div>
    </div>
    <button class="btn btn-primary" id="saveStudioPlanBtn" style="margin-top:12px;">Save Package</button>`,
    (body) => {
      body.querySelector('#saveStudioPlanBtn').addEventListener('click', async () => {
        try {
          const features = {};
          body.querySelectorAll('[data-pf]').forEach((el) => {
            features[el.dataset.pf] = el.checked;
          });
          await api('/api/v2/studio/admin/plans', 'POST', {
            code: body.querySelector('#spCode').value,
            name: body.querySelector('#spName').value,
            priceThb: Number(body.querySelector('#spPrice').value),
            maxLabels: Number(body.querySelector('#spMaxLabels').value),
            maxUsers: Number(body.querySelector('#spMaxUsers').value),
            active: body.querySelector('[data-csel="spActive"]').dataset.value === '1',
            description: body.querySelector('#spDesc').value,
            features,
          });
          toast('Package plan saved', 'ok');
          closeDrawer();
          await loadData();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    },
  );
}

function renderView() {
  if (!state.snap) return;
  const root = document.getElementById('viewRoot');
  const map = { tower: renderControlTower, orders: renderOrders, procurement: renderProcurement, wms: renderWms, ar: renderAr, finance: renderFinance, service: renderService, studio: renderStudioAdminView, master: renderMaster };
  root.innerHTML = (map[state.view] || renderControlTower)();
  bindViewEvents(root);
}

function bindViewEvents(root) {
  bindSelects(root, (id, val) => { if (id === 'ordSort') { state.ordersSort = val; renderView(); } });
  bindNumberFields(root);

  root.querySelectorAll('[data-goto]').forEach((el) => el.addEventListener('click', () => navigateTarget(el.dataset.goto)));

  root.querySelector('#toggleDaemonBtn')?.addEventListener('click', async () => {
    try {
      const next = !state.snap.automation.enabled;
      await api('/api/v2/automation/config', 'POST', { enabled: next });
      toast(next ? '15s Auto Daemon enabled' : '15s Auto Daemon paused', 'ok'); await loadData();
    } catch (err) { toast(err.message, 'err'); }
  });

  root.querySelectorAll('[data-mode]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try { await api('/api/v2/automation/config', 'POST', { mode: btn.dataset.mode }); toast(`Switched mode to ${btn.dataset.mode.toUpperCase()}`, 'ok'); await loadData(); }
      catch (err) { toast(err.message, 'err'); }
    }),
  );

  root.querySelectorAll('[data-sim]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        const res = await api('/api/v2/simulate', 'POST', { scenario: btn.dataset.sim });
        if (res.varianceHold) toast(`Simulated hold: ${res.reason}`, 'info');
        else toast(`Simulated: ${btn.dataset.sim}`, 'ok');
        await loadData();
      } catch (err) { toast(err.message, 'err'); }
    }),
  );

  root.querySelectorAll('[data-inspect-exc]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const exc = state.snap.exceptions.find((e) => e.id === btn.dataset.inspectExc);
      if (!exc) return;
      if (exc.category === 'CREDIT_HOLD') { state.view = 'orders'; updateChrome(); renderView(); openOrderDrawer(exc.ref_no); }
      else if (exc.category === '3WAY_VARIANCE') { state.view = 'procurement'; state.procTab = 'pos'; updateChrome(); renderView(); openPoMatchDrawer(exc.ref_no); }
      else if (exc.category === 'RETRY_DELIVERY' || exc.category === 'DELIVERY_ESCALATION') navigateTarget('wms:tms');
      else navigateTarget('ar:pdc');
    }),
  );

  root.querySelectorAll('[data-resolve-exc]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try { await api(`/api/v2/exceptions/${btn.dataset.resolveExc}/resolve`, 'POST', {}); toast('Exception resolved & posted to SQLite', 'ok'); await loadData(); }
      catch (err) { toast(err.message, 'err'); }
    }),
  );

  // Orders events
  root.querySelectorAll('[data-ord-status]').forEach((b) => b.addEventListener('click', () => { state.ordersStatus = b.dataset.ordStatus; state.ordersPage = 1; renderView(); }));
  root.querySelectorAll('[data-ord-layout]').forEach((b) => b.addEventListener('click', () => { state.ordersLayout = b.dataset.ordLayout; renderView(); }));
  const search = root.querySelector('#ordersSearch');
  if (search) search.addEventListener('input', () => { state.ordersQuery = search.value; state.ordersPage = 1; renderView(); const s2 = document.getElementById('ordersSearch'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } });
  root.querySelector('#ordPrevPage')?.addEventListener('click', () => { state.ordersPage = Math.max(1, state.ordersPage - 1); renderView(); });
  root.querySelector('#ordNextPage')?.addEventListener('click', () => { state.ordersPage += 1; renderView(); });
  root.querySelector('#ordSelAll')?.addEventListener('change', (e) => {
    root.querySelectorAll('[data-ord-chk]').forEach((chk) => { if (e.target.checked) state.ordersSelected.add(chk.dataset.ordChk); else state.ordersSelected.delete(chk.dataset.ordChk); });
    renderView();
  });
  root.querySelectorAll('[data-ord-chk]').forEach((chk) => chk.addEventListener('change', () => { if (chk.checked) state.ordersSelected.add(chk.dataset.ordChk); else state.ordersSelected.delete(chk.dataset.ordChk); renderView(); }));
  root.querySelector('#clearSelBtn')?.addEventListener('click', () => { state.ordersSelected.clear(); renderView(); });
  root.querySelectorAll('[data-bulk-act]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try { const r = await api('/api/rfq/bulk', 'POST', { ids: [...state.ordersSelected], action: btn.dataset.bulkAct }); toast(`Bulk ${btn.dataset.bulkAct}: updated ${r.updated} order(s)`, 'ok'); state.ordersSelected.clear(); await loadData(); }
      catch (err) { toast(err.message, 'err'); }
    }),
  );
  root.querySelectorAll('[data-open-order]').forEach((el) => el.addEventListener('click', () => openOrderDrawer(el.dataset.openOrder)));
  root.querySelector('#newOrderBtn')?.addEventListener('click', openNewOrderDrawer);

  // Procurement events
  root.querySelectorAll('[data-proc-tab]').forEach((b) => b.addEventListener('click', () => { state.procTab = b.dataset.procTab; renderView(); }));
  root.querySelector('#autoReplenishBtn')?.addEventListener('click', async () => {
    try { const r = await api('/api/v2/procurement/auto-replenish', 'POST', {}); toast(`Auto-replenish created ${r.createdCount} PR/RPO(s)`, 'ok'); await loadData(); }
    catch (err) { toast(err.message, 'err'); }
  });
  root.querySelector('#newPoBtn')?.addEventListener('click', openNewPoDrawer);
  root.querySelectorAll('[data-po-ship]').forEach((b) => b.addEventListener('click', async () => { try { await api(`/api/v2/procurement/${b.dataset.poShip}/ship`, 'POST', {}); toast('Marked supplier shipped', 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));
  root.querySelectorAll('[data-po-qc]').forEach((b) =>
    b.addEventListener('click', () => {
      const po = state.snap.purchaseOrders.find((p) => p.po_no === b.dataset.poQc);
      if (!po) return;
      openDrawer(
        `QC Receive · ${po.po_no}`,
        `${po.pr_no} · ${po.supplier_name}`,
        `${po.lines.map((l) => {
          const rem = Math.max(0, l.ordered_qty - l.received_pass_qty - l.received_fail_qty);
          return `<div class="form-grid" style="align-items:end;margin-bottom:8px;">
            <div class="field full"><b>${esc(l.sku)}</b> (Rem: ${rem})</div>
            <div class="field"><label>QC Pass Qty</label>${numberFieldHtml('', rem, { min: 0, max: rem, step: 1, dataAttr: `data-pass="${esc(l.sku)}"` })}</div>
            <div class="field"><label>QC Fail (Quarantine)</label>${numberFieldHtml('', 0, { min: 0, max: rem, step: 1, dataAttr: `data-fail="${esc(l.sku)}"` })}</div>
          </div>`;
        }).join('')}
        <div class="field"><label>QC Note</label><input class="input" id="qcNote" placeholder="Inspect adhesive/core/print quality" /></div>
        <button class="btn btn-success" id="saveQcBtn">Post Hub GRN (HGRN) + GRNI Accrual</button>`,
        (body) => {
          body.querySelector('#saveQcBtn').addEventListener('click', async () => {
            const passQtyBySku = {}; const failQtyBySku = {};
            body.querySelectorAll('[data-pass]').forEach((i) => { passQtyBySku[i.dataset.pass] = Number(i.value) || 0; });
            body.querySelectorAll('[data-fail]').forEach((i) => { failQtyBySku[i.dataset.fail] = Number(i.value) || 0; });
            try { const r = await api(`/api/v2/procurement/${po.po_no}/receive`, 'POST', { passQtyBySku, failQtyBySku, note: body.querySelector('#qcNote').value }); toast(`Posted ${r.hgrnNo} (${r.anyPass} pass / ${r.anyFail} fail)`, 'ok'); closeDrawer(); await loadData(); }
            catch (err) { toast(err.message, 'err'); }
          });
        },
      );
    }),
  );
  root.querySelectorAll('[data-po-match]').forEach((b) => b.addEventListener('click', () => openPoMatchDrawer(b.dataset.poMatch)));

  // WMS & TMS
  root.querySelectorAll('[data-wms-tab]').forEach((b) => b.addEventListener('click', () => { state.wmsTab = b.dataset.wmsTab; renderView(); }));
  root.querySelectorAll('[data-quick-dispatch]').forEach((b) =>
    b.addEventListener('click', async () => {
      try { await api(`/api/v2/orders/${b.dataset.quickDispatch}/dispatch`, 'POST', {}); toast(`Dispatched ${b.dataset.quickDispatch} & assigned route`, 'ok'); await loadData(); }
      catch (err) { toast(err.message, 'err'); }
    }),
  );
  root.querySelectorAll('[data-adj-sku]').forEach((b) =>
    b.addEventListener('click', () => {
      openDrawer(`Adjust Stock · ${b.dataset.adjSku}`, 'Posts balanced GL adjustment (1140 ↔ 5200)',
        `<div class="field"><label>Qty Delta (+/-)</label>${numberFieldHtml('adjDelta', 5, { step: 1 })}</div>
         <div class="field"><label>Reason</label><input class="input" id="adjNote" value="Cycle count adjustment" /></div>
         <button class="btn btn-primary" id="saveAdjBtn">Save Adjustment</button>`,
        (body) => body.querySelector('#saveAdjBtn').addEventListener('click', async () => {
          try { await api('/api/v2/wms/adjust', 'POST', { sku: b.dataset.adjSku, qtyDelta: Number(body.querySelector('#adjDelta').value), note: body.querySelector('#adjNote').value }); toast('Stock adjusted & GL posted', 'ok'); closeDrawer(); await loadData(); }
          catch (err) { toast(err.message, 'err'); }
        }),
      );
    }),
  );
  root.querySelectorAll('[data-quar-sku]').forEach((b) =>
    b.addEventListener('click', () => {
      const prod = state.snap.products.find((p) => p.sku === b.dataset.quarSku); if (!prod) return;
      openDrawer(`Quarantine Disposition · ${prod.sku}`, `Defective stock in Quarantine (1145): ${prod.quarantine} ${prod.unit}`,
        `<div class="form-grid">
          <div class="field"><label>Qty to Dispose</label>${numberFieldHtml('qQty', prod.quarantine, { min: 1, max: prod.quarantine, step: 1 })}</div>
          <div class="field"><label>Disposition</label>${selectHtml('qAct', [{ value: 'vendor_return', label: 'Return to Vendor (GRNI)' }, { value: 'scrap', label: 'Scrap Write-Off (5200)' }], 'vendor_return')}</div>
          <div class="field full"><label>Note</label><input class="input" id="qNote" placeholder="Crushed core / vendor credit agreed" /></div>
        </div>
        <button class="btn btn-danger" id="saveQuarBtn">Post Quarantine Disposition</button>`,
        (body) => body.querySelector('#saveQuarBtn').addEventListener('click', async () => {
          try { await api('/api/v2/wms/quarantine-dispose', 'POST', { sku: prod.sku, qty: Number(body.querySelector('#qQty').value), action: body.querySelector('[data-csel="qAct"]').dataset.value, note: body.querySelector('#qNote').value }); toast('Quarantine disposed & GL posted', 'ok'); closeDrawer(); await loadData(); }
          catch (err) { toast(err.message, 'err'); }
        }),
      );
    }),
  );
  root.querySelectorAll('[data-stop-pod]').forEach((b) => b.addEventListener('click', async () => { try { await api('/api/v2/tms/stop', 'POST', { stopId: b.dataset.stopPod, status: 'delivered', podReceiver: 'Warehouse Receiver' }); toast('POD recorded & Customer GRN auto-synced!', 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));
  root.querySelectorAll('[data-stop-fail]').forEach((b) => b.addEventListener('click', async () => { try { const r = await api('/api/v2/tms/stop', 'POST', { stopId: b.dataset.stopFail, status: 'failed', failReason: 'Receiver unavailable' }); toast(r.status === 'rerouted' ? `Auto re-routed to ${r.retryRouteNo} (#${r.attempt})` : `Escalated ${r.escalatedTicket}`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));

  // AR, Billing & Treasury
  root.querySelectorAll('[data-ar-tab]').forEach((b) => b.addEventListener('click', () => { state.arTab = b.dataset.arTab; renderView(); }));
  root.querySelector('#runDunningBtn')?.addEventListener('click', async () => { try { const r = await api('/api/v2/ar/dunning', 'POST', {}); toast(`Dunning updated ${r.updated} AR (${r.heldCustomers} hold)`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } });
  root.querySelector('#createBnBtn')?.addEventListener('click', () => {
    const unbilled = state.snap.arInvoices.filter((a) => a.balance_due > 0.01 && !a.bn_no);
    if (!unbilled.length) { toast('No unbilled open invoices', 'err'); return; }
    const custIds = [...new Set(unbilled.map((a) => a.customer_id))];
    const custOpts = custIds.map((id) => ({ value: id, label: state.snap.customers.find((c) => c.customerId === id)?.customerName || id }));
    let selCust = custIds[0];
    const renderInvList = (body) => {
      const list = unbilled.filter((a) => a.customer_id === selCust);
      const box = body.querySelector('#bnInvBox');
      box.innerHTML = list.map((a) => `<div class="check-row"><label><input type="checkbox" data-bn-inv="${esc(a.inv_no)}" data-amt="${a.balance_due}" checked /> <span class="mono">${esc(a.inv_no)}</span> · due ${fmtDate(a.due_date)}</label><b class="num">${money(a.balance_due)}</b></div>`).join('');
      const updateSum = () => { const sum = [...box.querySelectorAll('[data-bn-inv]:checked')].reduce((acc, el) => acc + Number(el.dataset.amt || 0), 0); body.querySelector('#bnTotal').textContent = money(sum); };
      box.querySelectorAll('[data-bn-inv]').forEach((el) => el.addEventListener('change', updateSum)); updateSum();
    };
    openDrawer('Group Billing Note (BN)', 'Select customer & open invoices to bundle',
      `<div class="field"><label>Customer</label>${selectHtml('bnCust', custOpts, selCust)}</div>
       <div style="display:flex;flex-direction:column;gap:6px;" id="bnInvBox"></div>
       <div class="card" style="background:var(--blue-soft);box-shadow:none;display:flex;justify-content:space-between;"><span>Selected Total</span><b class="num" id="bnTotal">฿0.00</b></div>
       <button class="btn btn-primary" id="doBnBtn">Create Billing Note (BN)</button>`,
      (body) => {
        renderInvList(body);
        bindSelects(body, (_, val) => { selCust = val; renderInvList(body); });
        body.querySelector('#doBnBtn').addEventListener('click', async () => {
          const invNos = [...body.querySelectorAll('[data-bn-inv]:checked')].map((el) => el.dataset.bnInv);
          if (!invNos.length) { toast('Select at least one invoice', 'err'); return; }
          try { const r = await api('/api/v2/ar/billing-note', 'POST', { customerId: selCust, invNos }); toast(`Created ${r.billingNote.bn_no}`, 'ok'); closeDrawer(); state.arTab = 'bn'; await loadData(); }
          catch (err) { toast(err.message, 'err'); }
        });
      },
    );
  });
  root.querySelectorAll('[data-pay-bn]').forEach((b) =>
    b.addEventListener('click', () => {
      const bn = state.snap.billingNotes.find((x) => x.bn_no === b.dataset.payBn); if (!bn) return;
      openDrawer(`Collect Billing Note · ${bn.bn_no}`, `${bn.customer_name} · Open ${money(bn.openBalance)}`,
        `<div class="form-grid">
          <div class="field full"><label>Method</label>${selectHtml('bnMethod', [{ value: 'Bank Transfer', label: 'Bank Transfer' }, { value: 'PromptPay QR Webhook', label: 'PromptPay QR Webhook' }, { value: 'Cash', label: 'Cash' }, { value: 'Cheque (PDC)', label: 'Cheque (PDC)' }], 'Bank Transfer')}</div>
          <div class="field"><label>WHT Rate (%)</label>${selectHtml('bnWht', [{ value: '0', label: '0%' }, { value: '1', label: '1%' }, { value: '3', label: '3% (50 ทวิ)' }], '3')}</div>
          <div class="field"><label>Bank</label><input class="input" id="bnBank" value="KBANK" /></div>
          <div class="field full"><label>Ref / Cheque No.</label><input class="input" id="bnRef" placeholder="SLIP / CHQ" /></div>
        </div>
        <button class="btn btn-success" id="saveBnPayBtn">Settle All Open Invoices in ${esc(bn.bn_no)}</button>`,
        (body) => body.querySelector('#saveBnPayBtn').addEventListener('click', async () => {
          try {
            const r = await api(`/api/v2/ar/billing-note/${encodeURIComponent(bn.bn_no)}/pay`, 'POST', {
              method: body.querySelector('[data-csel="bnMethod"]').dataset.value,
              whtRate: Number(body.querySelector('[data-csel="bnWht"]').dataset.value),
              bankName: body.querySelector('#bnBank').value,
              refCode: body.querySelector('#bnRef').value,
              chequeNo: body.querySelector('#bnRef').value,
            });
            toast(`Settled ${r.receipts.length} invoice(s) on ${bn.bn_no}`, 'ok'); closeDrawer(); await loadData();
          } catch (err) { toast(err.message, 'err'); }
        }),
      );
    }),
  );
  root.querySelectorAll('[data-rc-inv]').forEach((b) =>
    b.addEventListener('click', () => {
      const ar = state.snap.arInvoices.find((a) => a.inv_no === b.dataset.rcInv);
      openDrawer(`Receive Payment · ${ar.inv_no}`, `${ar.customer_name} · Due ${money(ar.balance_due)}`,
        `<div class="form-grid">
          <div class="field"><label>Gross Amount</label>${numberFieldHtml('rcAmt', ar.balance_due, { min: 0.01, max: ar.balance_due, step: 100 })}</div>
          <div class="field"><label>WHT Rate (%)</label>${selectHtml('rcWht', [{ value: '0', label: '0% (No WHT)' }, { value: '1', label: '1% Transport' }, { value: '3', label: '3% Service (50 ทวิ)' }], '3')}</div>
          <div class="field full"><label>Method</label>${selectHtml('rcMethod', [{ value: 'Bank Transfer', label: 'Bank Transfer' }, { value: 'PromptPay QR Webhook', label: 'PromptPay QR Webhook' }, { value: 'Cash', label: 'Cash' }, { value: 'Cheque (PDC)', label: 'Cheque (PDC)' }], 'Bank Transfer')}</div>
          <div class="field"><label>Bank</label><input class="input" id="rcBank" value="KBANK" /></div>
          <div class="field"><label>Ref / Cheque No.</label><input class="input" id="rcRef" placeholder="SLIP / CHQ" /></div>
        </div>
        <button class="btn btn-success" id="saveRcBtn">Issue Receipt (RC) &amp; Post GL</button>`,
        (body) => body.querySelector('#saveRcBtn').addEventListener('click', async () => {
          try {
            const r = await api('/api/v2/ar/receipt', 'POST', { invNo: ar.inv_no, amount: Number(body.querySelector('#rcAmt').value), whtRate: Number(body.querySelector('[data-csel="rcWht"]').dataset.value), method: body.querySelector('[data-csel="rcMethod"]').dataset.value, bankName: body.querySelector('#rcBank').value, refCode: body.querySelector('#rcRef').value, chequeNo: body.querySelector('#rcRef').value });
            toast(`Issued ${r.receipt.no}${r.receipt.wht_cert_no ? ` + ${r.receipt.wht_cert_no}` : ''}`, 'ok'); closeDrawer(); await loadData();
          } catch (err) { toast(err.message, 'err'); }
        }),
      );
    }),
  );
  root.querySelectorAll('[data-chq-act]').forEach((b) => b.addEventListener('click', async () => { try { await api('/api/v2/treasury/cheque', 'POST', { rcNo: b.dataset.chqAct, status: b.dataset.st }); toast(`Cheque marked ${b.dataset.st}`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));

  // Financials
  root.querySelectorAll('[data-fin-tab]').forEach((b) => b.addEventListener('click', () => { state.financeTab = b.dataset.finTab; renderView(); }));
  root.querySelectorAll('[data-period-toggle]').forEach((b) => b.addEventListener('click', async () => { try { await api('/api/v2/master/period', 'POST', { ym: b.dataset.periodToggle, status: b.dataset.next }); toast(`Period ${b.dataset.periodToggle} → ${b.dataset.next}`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));
  root.querySelectorAll('[data-pv-ap]').forEach((b) =>
    b.addEventListener('click', () => {
      const bill = state.snap.apBills.find((x) => x.ap_no === b.dataset.pvAp);
      openDrawer(`Pay Supplier Bill · ${bill.ap_no}`, `${bill.supplier_name} · Due ${money(bill.balance_due)}`,
        `<div class="form-grid">
          <div class="field"><label>Gross Payment</label>${numberFieldHtml('pvAmt', bill.balance_due, { min: 0.01, max: bill.balance_due, step: 100 })}</div>
          <div class="field"><label>WHT Payable (%)</label>${selectHtml('pvWht', [{ value: '0', label: '0%' }, { value: '1', label: '1%' }, { value: '3', label: '3%' }], '0')}</div>
        </div>
        <button class="btn btn-primary" id="savePvBtn">Issue PV &amp; Post GL</button>`,
        (body) => body.querySelector('#savePvBtn').addEventListener('click', async () => {
          try { const r = await api('/api/v2/ap/payment', 'POST', { apNo: bill.ap_no, amount: Number(body.querySelector('#pvAmt').value), whtRate: Number(body.querySelector('[data-csel="pvWht"]').dataset.value), method: 'Bank Transfer' }); toast(`Issued ${r.payment.no}`, 'ok'); closeDrawer(); await loadData(); }
          catch (err) { toast(err.message, 'err'); }
        }),
      );
    }),
  );

  // Service & Telemetry (FSM Workbench)
  root.querySelectorAll('[data-srv-tab]').forEach((b) => b.addEventListener('click', () => { state.serviceTab = b.dataset.srvTab; renderView(); }));
  root.querySelectorAll('[data-srv-layout]').forEach((b) => b.addEventListener('click', () => { state.serviceLayout = b.dataset.srvLayout; renderView(); }));
  root.querySelector('#newSrvBtn')?.addEventListener('click', () => openNewServiceCaseDrawer());
  root.querySelector('#newRmaBtn')?.addEventListener('click', () => openRmaDrawer());
  root.querySelectorAll('[data-open-srv]').forEach((el) => el.addEventListener('click', () => openServiceCaseDrawer(el.dataset.openSrv)));
  root.querySelectorAll('[data-open-dev-case]').forEach((b) => b.addEventListener('click', () => {
    const dev = state.snap.devices.find((d) => d.device_id === b.dataset.openDevCase);
    openNewServiceCaseDrawer({ customerId: dev?.customer_id, deviceId: dev?.device_id, type: 'PRINTER_REPAIR', summary: `Repair / PM inspection for ${dev?.printer_model || ''} (${dev?.device_id || ''})` });
  }));
  root.querySelectorAll('[data-fc-reorder]').forEach((b) =>
    b.addEventListener('click', async () => {
      const [customerId, sku] = b.dataset.fcReorder.split(':');
      try {
        const res = await api('/api/v2/orders', 'POST', { customerId, lines: [{ sku, qty: 12 }], originRef: 'FORECAST-REORDER', originDetail: `Manual reorder from depletion forecast (${sku})`, autoAdvance: true });
        toast(`Created ${res.order.id}`, 'ok'); await loadData();
      } catch (err) { toast(err.message, 'err'); }
    }),
  );
  root.querySelectorAll('[data-pm-reset]').forEach((b) => b.addEventListener('click', async () => { try { await api('/api/v2/service/pm-reset', 'POST', { deviceId: b.dataset.pmReset }); toast(`PM reset completed for ${b.dataset.pmReset}`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));

  // Studio Plans & Accounts
  root.querySelectorAll('[data-studio-tab]').forEach((b) => b.addEventListener('click', () => { state.studioTab = b.dataset.studioTab; renderView(); }));
  root.querySelector('#addStudioPlanBtn')?.addEventListener('click', () => openStudioPlanDrawer(null));
  root.querySelectorAll('[data-edit-plan]').forEach((b) => b.addEventListener('click', () => {
    const plan = (state.studioAdmin?.plans || []).find((p) => p.code === b.dataset.editPlan);
    openStudioPlanDrawer(plan || null);
  }));
  root.querySelectorAll('[data-manage-org]').forEach((b) => b.addEventListener('click', () => {
    const org = (state.studioAdmin?.orgs || []).find((o) => o.id === b.dataset.manageOrg);
    openStudioOrgDrawer(org || null);
  }));

  // Master Data CRUD
  root.querySelectorAll('[data-master-tab]').forEach((b) => b.addEventListener('click', () => { state.masterTab = b.dataset.masterTab; renderView(); }));
  root.querySelectorAll('[data-rule-toggle]').forEach((sw) => sw.addEventListener('click', async () => { try { await api('/api/v2/automation/config', 'POST', { rules: { [sw.dataset.ruleToggle]: sw.dataset.next === '1' } }); toast(`Updated ${sw.dataset.ruleToggle}`, 'ok'); await loadData(); } catch (err) { toast(err.message, 'err'); } }));
  root.querySelector('#addCustBtn')?.addEventListener('click', () => openCustomerDrawer(null));
  root.querySelectorAll('[data-edit-cust]').forEach((b) => b.addEventListener('click', () => openCustomerDrawer(state.snap.customers.find((x) => x.customerId === b.dataset.editCust))));
  root.querySelector('#addSupBtn')?.addEventListener('click', () => openSupplierDrawer(null));
  root.querySelectorAll('[data-edit-sup]').forEach((b) => b.addEventListener('click', () => openSupplierDrawer(state.snap.suppliers.find((x) => x.id === b.dataset.editSup))));
  root.querySelector('#addProdBtn')?.addEventListener('click', () => openProductDrawer(null));
  root.querySelectorAll('[data-edit-prod]').forEach((b) => b.addEventListener('click', () => openProductDrawer(state.snap.products.find((x) => x.sku === b.dataset.editProd))));
  root.querySelector('#addFleetBtn')?.addEventListener('click', () => openFleetDrawer(null));
  root.querySelectorAll('[data-edit-fleet]').forEach((b) => b.addEventListener('click', () => openFleetDrawer(state.snap.fleet.find((x) => x.id === b.dataset.editFleet))));
  root.querySelector('#addCoaBtn')?.addEventListener('click', () => openCoaDrawer(null));
  root.querySelectorAll('[data-edit-coa]').forEach((b) => b.addEventListener('click', () => openCoaDrawer(state.snap.coa.find((x) => x.code === b.dataset.editCoa))));
}

/* Global Chrome Listeners */
document.querySelectorAll('#mainNav .nav-item').forEach((btn) => btn.addEventListener('click', () => { state.view = btn.dataset.view; updateChrome(); renderView(); }));
document.getElementById('toggleSidebarBtn').addEventListener('click', () => document.getElementById('appShell').classList.toggle('collapsed'));
document.getElementById('refreshBtn').addEventListener('click', () => loadData());
document.getElementById('runCycleBtn').addEventListener('click', async () => {
  try { const r = await api('/api/v2/automation/run', 'POST', {}); toast(`Auto Cycle: ${r.executed} executed, ${r.held} held`, 'ok'); await loadData(); }
  catch (err) { toast(err.message, 'err'); }
});

document.getElementById('adminLoginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('admError');
  const btn = document.getElementById('admSubmitBtn');
  errEl.style.display = 'none';
  btn.disabled = true;
  try {
    const email = document.getElementById('admEmail').value.trim();
    const password = document.getElementById('admPass').value;
    const res = await fetch('/api/v2/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Sign-in failed');
    }
    showAdminGate(false);
    document.getElementById('admPass').value = '';
    toast(`Signed in as ${data.adminEmail}`, 'ok');
    await loadData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('adminLogoutBtn')?.addEventListener('click', async () => {
  await fetch('/api/v2/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  state.snap = null;
  state.studioAdmin = null;
  showAdminGate(true);
});

loadData();
setInterval(() => {
  const gate = document.getElementById('adminAuthGate');
  if (gate && !gate.hidden) return;
  if (!document.getElementById('drawer').classList.contains('open') && document.activeElement?.tagName !== 'INPUT') {
    loadData(true);
  }
}, 15_000);
