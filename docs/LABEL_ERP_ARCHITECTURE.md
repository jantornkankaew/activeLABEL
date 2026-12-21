# Active 5 Autonomous Label ERP v2 — Architecture & Status

> **Goal:** Zero-touch, end-to-end ERP purpose-built for **Barcode / RFID Label & Supplies Trading** — running automatically by policy while preserving **Manual Override + Exception Queues** at every control point.

> **Status (2026-12-20):** Rebuilt clean-slate in `central-server/` on **Node built-in `node:sqlite` (`DatabaseSync`, WAL mode, `PRAGMA foreign_keys = ON`)** with ACID transactions, relational schema (25+ tables), 12-rule zero-touch autonomous engine, 15 printable A4 Thai/English documents, and a single-glance **Control Tower** UI on `http://127.0.0.1:4180/`.

---

## 1. End-to-End Autonomous Lifecycle

```mermaid
flowchart LR
  A["activeLABEL<br/>Print Telemetry / Reorder"] --> B["Auto-RFQ<br/>(Roll Depletion Forecast)"]
  B --> C["Auto-QT<br/>(Tiered Price + VAT 7%)"]
  C --> D{"Credit Gate<br/>(Limit / 90+d Hold)"}
  D -- "OK" --> E["Customer PO<br/>+ Stock Reserve"]
  D -- "Hold / Over" --> EX["Exception Queue<br/>(Human Override)"]
  E --> F{"Hub Stock<br/>Available?"}
  F -- "Enough" --> I["Auto-INV<br/>(AR + GL)"]
  F -- "Short" --> G["Auto-SPO / RPO<br/>(Supplier PO)"]
  G --> H["Vendor Ship<br/>+ Partial/QC HGRN"]
  H --> M3{"3-Way Match<br/>(0.5% tol)"}
  M3 -- "OK" --> AP["AP Bill + Input VAT<br/>+ Inventory 1140"]
  M3 -- "Variance" --> EX
  H --> I
  I --> BN["Auto-BN<br/>(Billing Statement)"]
  I --> DO["Auto-DO + COGS GL<br/>+ Zone Route (TMS)"]
  DO --> POD{"Delivered?"}
  POD -- "Yes" --> GRN["Auto Customer GRN<br/>(Replenish Forecast)"]
  POD -- "No (<3x)" --> RR["Auto Re-Route<br/>(Next Day Retry)"]
  POD -- "No (3x)" --> SRV["DELIVERY_ESCALATION<br/>SRV Ticket"]
  GRN --> RC["RC / PromptPay QR / PDC<br/>+ WHT 50 ทวิ (1%/3%)"]
  GRN --> AS["Auto Warranty Ticket<br/>+ Printhead km PM"]
  RMA["RMA Return"] --> Q["Quarantine 1145<br/>+ CN / Replacement DO"]
  RC --> GL["Balanced Double-Entry GL<br/>(TB / P&L / BS / ภ.พ.30)"]
  AP --> PV["AP PV Payment<br/>(+ WHT ภ.ง.ด.3/53)"]
  PV --> GL
```

---

## 2. Live Implementation Modules (`central-server/`)

| Module | File | Responsibility |
|---|---|---|
| **Database & ACID Layer** | [db.mjs](../central-server/db.mjs) | `node:sqlite` WAL + FK schema (25+ tables), re-entrant `tx()` (`BEGIN IMMEDIATE` / `SAVEPOINT`), atomic `doc_sequences`, 17-account Thai B2B Chart of Accounts (`1101`–`5200`), 12 default policy rules |
| **ERP Domain & Auto-Pilot Engine** | [erp-engine.mjs](../central-server/erp-engine.mjs) | Strict privacy-allowlisted telemetry (`sanitizePrintEvent`), roll depletion forecasting + Printhead km PM, multi-line orders with tiered pricing, credit gate, stock reservation + back-to-back `SPO` / auto `RPO`, partial/QC `HGRN` (`Pass` vs `Quarantine`), 0.5% tolerance 3-way match, `INV` + `BN`, `DO` + zone routing + `POD → GRN` auto-sync, max-3x auto re-route, `RC` (Cash/Transfer/PromptPay QR/PDC Cheque + WHT 50 ทวิ), cheque clear/bounce GL reversal, `PV`, auto-dunning (`T-3/T+1/T+7/T+30`), `CN`/`DN`, RMA quarantine, Trial Balance, P&L, Balance Sheet, VAT ภ.พ.30, Period Close lock, 1-click scenario simulator |
| **Printable A4 Renderer** | [documents.mjs](../central-server/documents.mjs) | 15 printable Thai/English A4 HTML documents: `rfq`, `qt`, `po`, `spo`, `rpo`, `hgrn`, `inv`, `cn`, `dn`, `bn`, `do`, `grn`, `rc`, `pv`, `wht` (50 ทวิ) |
| **HTTP Router & Daemon** | [server.mjs](../central-server/server.mjs) | Full `/api/v2/*` surface + 100% backward-compatible `/api/print-events`, `/api/stats`, `/api/rfq*` for `activeLABEL` Studio + 15s autonomous scheduler |
| **Control Tower UI** | [index.html](../central-server/public/index.html), [erp.css](../central-server/public/erp.css), [app.js](../central-server/public/app.js) | Active 5 Blue (`#008CD2`) + Leaf Green (`#6EB43F`), custom `role="listbox"` selects, tabular numerals, collapsible sidebar with 8 views: Control Tower, Commercial & Orders (List/Kanban + Drawer), Procurement & 3-Way Match, Warehouse & TMS, AR/Billing/Treasury, AP & Financials, After-Sales & Telemetry, Master Data & 12 Auto Rules |
| **Automated Tests** | [erp-v2.test.mjs](../central-server/test/erp-v2.test.mjs) | 5 integration tests on `:memory:` SQLite verifying privacy strip, dedupe, depletion/PM, full zero-touch multi-line lifecycle, credit hold, 3-fail delivery escalation, PDC bounce reversal, RMA→CN, period close lock, all A4 docs, and GL invariants (`|Dr - Cr| < 0.01`, `|Assets - (L+E)| < 0.01`) |

---

## 3. Verification Status & Honest Production Gaps

- **Verified locally (2026-12-20 / 2026-12-21)**:
  - `node --test central-server/test/erp-v2.test.mjs` — **8/8 pass** (includes **Field Service FSM** dispatch/diagnose/WMS spare parts `OUT_SERVICE`/GL `4120` billing/PM reset/vendor quarantine return/A4 `SRV` Job Sheet, **100% Sub-Ledger ↔ GL reconciliation** with `฿0.00` diff on `1140`, `1145`, `1120`, `2110`, `1115`, `2112 GRNI` accrual, **Stock Card conservation** `∑ ON_HAND movements === product.on_hand` from `OB-202611-0001`, **zero orphan POs**, causal telemetry `EV-202612-0005 → RFQ → QT`, universal lineage drawer API, GL account T-Ledger drill-down, BN batch payment, `OB`/`PR`/`SRV` A4 vouchers)
  - `npm --prefix web run build && npm --prefix web test` — **13/13 pass**
  - Live API smoke check on `http://127.0.0.1:4180/` (`erp_v2.sqlite`) — `glBalanced: true`, `subledgerReconciled: true`, `SRV-202612-0004` (`PRINTER_REPAIR`, `Somkiat T. (BKK Field)`, `onsite`, `diagnosing`, `฿1,200` labor) + A4 Job Sheet HTTP `200`.
- **UI Standards & Full CRUD**:
  - Authentic dual-sweep SVG `BrandLogo` (`activeLABEL ERP`), inline SVG sidebar icons, `NumberField` (`−`/`+` steppers, native spinners hidden), `SelectField` (`role="listbox"`, `Escape` dismiss, Active Blue `✓`), 15s daemon toggle, 7-stage Flow Map with `฿` values + health dots, Order Drawer 6-stage horizontal stepper, bulk actions/sort/pagination, and full Add/Edit drawers for Customers, Suppliers, Products & Tiers, Fleet, and Chart of Accounts.
- **Not yet production-ready (hardening roadmap)**:
  1. **Database & HA**: Migrate SQLite prototype → **PostgreSQL** with backups, migrations, and row-level locking for multi-tenant concurrent scale.
  2. **Auth & RBAC**: Add JWT/SSO login, tenant isolation, and role-based approval permissions (Admin / Sales / Buyer / Warehouse / Driver / Accounting / Customer Portal).
  3. **Legal & External Integrations**: Real **Thai Revenue Dept. e-Tax Invoice / e-Receipt**, live **PromptPay / Bank Statement webhook** (currently simulated locally), real **Driver Mobile PWA** (GPS/photo POD/signature), **Carrier APIs** (Flash/Kerry/DHL), and **Vendor EDI** portal.
  4. **Legacy Archive**: Older JSON prototype files (`erp-ledger.mjs`, `automation-engine.mjs`, `data/*.json`) have been archived non-destructively in `central-server/legacy-v1-archive/`.
