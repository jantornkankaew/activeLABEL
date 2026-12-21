# activeLABEL Autonomous Label ERP — Product Requirements Specification (PRD)

> **Purpose:** Complete handoff specification to design & build a cohesive, production-grade, **zero-touch autonomous ERP** purpose-built for **Barcode / RFID Label, Ribbon & Auto-ID Supplies Trading** — integrated with the `activeLABEL` Studio client app.

---

## 1. Core Vision & Design Principles

1. **Autonomous-First, Manual-Always-Supported:**
   - Every routine business step runs automatically by policy rules (Zero-Touch).
   - Humans act as **monitors & exception handlers** — stepping in only for holds, failures, overrides, or policy changes.
2. **One Cohesive System (NOT Patchwork Pages):**
   - Design the **data model, state machine, double-entry accounting, and UX shell together upfront** before coding screens.
   - The landing screen is a **single-glance Control Tower** showing the entire business flow left-to-right + prioritized **Attention Needed (Exceptions)** + **Live Auto-Pilot Stream**.
3. **Strict Privacy Boundary with `activeLABEL` Client:**
   - Client print telemetry sends **only allowlisted anonymous aggregate fields** (`customerId`, `deviceId`, `widthMm`, `heightMm`, `gapMm`, `copies`, `dpi`, `mediaType`, `printerModel`, `status`, `createdAt`).
   - **Never** send label text, barcodes, serial numbers, EPC/TID, images, rasters, or internal IPs.
4. **Thai B2B Commercial & Tax Compliance:**
   - Sequential monthly document numbering for every legal/operational document.
   - **VAT 7%** (Output VAT vs Input VAT, Net VAT Payable).
   - **Withholding Tax (WHT 1% / 3%, ใบ 50 ทวิ)** and **Post-Dated Cheques (PDC)**.
   - Balanced **double-entry General Ledger (`Dr === Cr`)** automatically posted on every financial event.
5. **UI Theme (from `docs/UI_STANDARDS.md`):**
   - Active 5 Blue (`#008CD2`) + Leaf Green (`#6EB43F`), clean neutral surfaces, tabular numerals, minimal clutter, zero horizontal overflow.

---

## 2. End-to-End Business & Document Lifecycle

### A. Complete Connected Flow
```text
activeLABEL Client (Print Telemetry / Reorder)
  → 1. RFQ (Request for Quotation)         [RFQ-YYYYMM-XXXX]
  → 2. Quotation (QT, +VAT 7%)             [QT-YYYYMM-XXXX]
  → 3. Credit Control Gate (Limit/Hold)    [PASS → auto | HOLD → Exception Queue]
  → 4. Customer Purchase Order (PO)        [PO-YYYYMM-XXXX]
  → 5. Hub Stock Check
       ├─ Enough Stock → allocate/reserve
       └─ Short Stock  → Back-to-Back Supplier PO [SPO-YYYYMM-XXXX]
                           → Vendor Ship / EDI Tracking
                           → Hub QC Inspection (Pass / Partial / Fail→RMA)
                           → Hub GRN       [HGRN-YYYYMM-XXXX] → Stock IN + AP Bill + Input VAT + GL
  → 6. Tax Invoice (INV, +VAT 7%)          [INV-YYYYMM-XXXX] → AR Open + Output VAT + GL
  → 7. Billing Note (BN, group INVs)       [BN-YYYYMM-XXXX]
  → 8. Delivery Order (DO)                 [DO-YYYYMM-XXXX] → Stock OUT + COGS GL
  → 9. TMS Route Planning (Zone/Driver)    [RT-YYYYMM-XXXX]
       ├─ Delivered (POD signed) → Customer GRN [GRN-YYYYMM-XXXX] → Customer Stock +qty
       ├─ Failed (<3 attempts)   → Auto Re-Route next-day retry route (#2 / #3)
       └─ Failed (3 attempts)    → Auto High-Priority SRV ticket (return/contact)
  → 10. Payment Receipt (RC)               [RC-YYYYMM-XXXX]
        ├─ Cash / Bank Transfer / PromptPay QR (webhook auto-reconcile)
        ├─ Post-Dated Cheque (PDC) → Pending Clear → Clear (Bank) / Bounce (restore AR)
        └─ WHT 0% / 1% / 3% deduction → Net Received + restore Customer Credit Limit
  → 11. Supplier Payment Voucher (PV)      [PV-YYYYMM-XXXX] → clear AP + GL
  → 12. After-Sales & Loop Closure         [SRV-YYYYMM-XXXX]
        └─ Warranty check, scan-quality follow-up, RMA/CN, printhead PM, reorder reminder
```

### B. Independent Stock Replenishment Loop (Without Waiting for Customer PO)
```text
Hub Stock (available <= reorderPoint)
  → Auto Replenishment PO [RPO-YYYYMM-XXXX]
  → Vendor Ship → QC Pass/Fail → Partial/Full Receive → HGRN → Stock IN + AP + GL
```

---

## 3. Functional Requirements by Module

### 3.1 Control Tower (Single-Glance Home)
- Global Mode Switcher: **`Full Auto (Zero-Touch)`** | **`Hybrid (Auto + Exceptions)`** | **`Manual (Human Only)`**
- Background Scheduler toggle + **`Run Auto Cycle`** trigger
- 4 North-Star KPIs: **Pipeline Value (incl. VAT)**, **Cash Collected**, **Hub Stock Value**, **Needs Attention (count)**
- **7-Stage Connected Flow Map** (left → right) showing live count, value, and health dot (`OK / WARN / ALERT`)
- **Attention Needed (Exceptions Queue)** with 1-click actions (Low Stock, Failed/Retry Delivery, Pending Cheques, Credit Hold, Open RFQs, RMA/High-Priority Tickets)
- **Live Auto-Pilot Stream** (real-time audit of automated actions)

### 3.2 Auto-Pilot Policy Engine (11 Independent Rules)
Each rule toggleable **`AUTO` / `MANUAL`**:
1. Auto-Quote (`RFQ → QT` from Price Book + VAT 7%)
2. Auto Credit Control Gate (block/hold if `HOLD` or `availableCredit < grandTotal`)
3. Auto Back-to-Back `SPO` (`available < qty`)
4. Auto Vendor EDI/Webhook Receive (`SPO → Ship → HGRN`)
5. Auto-Invoice (`INV` + AR + GL)
6. Auto-Dispatch (`DO` + Stock OUT + COGS GL)
7. Auto-Billing Note (`BN` grouping open unbilled INVs per customer)
8. Auto Payment Receipt (`RC` via gateway/bank webhook + restore credit)
9. Auto After-Sales (`SRV` warranty & reorder reminder after `GRN`)
10. Auto Route Planning & Failed Delivery Re-Route (max 3x, then escalate `SRV`)
11. Auto Stock Replenishment (`RPO` when `available <= reorderPoint`)

### 3.3 Sales, CRM & Orders
- Multi-tenant customer separation (`customerId`, `customerName`)
- **List (paginated table + search + sort + bulk actions + CSV export)** and **Kanban (6-stage board + aging + progress bar + CTAs)**
- Slide-over **Order Detail Drawer** with horizontal stepper, **Linked Documents Chain**, **Back-to-Back Gross Margin (`Sell − Cost`, `%`)**, and full Audit Timeline
- Multi-line items, volume/tiered pricing, **Credit Note (CN) / Debit Note (DN)**, printable **A4 PDF** for every document

### 3.4 Procurement (P2P) & Supplier Management
- Unified **`Supplier POs & Receiving`** workbench (both Back-to-Back `SPO` and Auto-Replenish `RPO`)
- **Partial Receiving**, **QC Pass/Fail** (fail auto-raises high-priority RMA ticket), ETA tracking & overdue alerts
- **3-Way Match** (`SPO` vs `HGRN` vs Vendor Invoice), vendor lead-time & defect scorecards

### 3.5 Warehouse Management (WMS)
- Real-time `On-Hand`, `Reserved`, `Available`, `Weighted Avg Cost`, `Stock Value`, `Reorder Point`
- Immutable movement ledger (`IN_HGRN`, `OUT_DO`, `ADJUST`, `RESERVE`, `RETURN_RMA`)
- Future/target: Lot/Batch & Expiry, bin/rack locations, barcode scan picking/receiving, multi-warehouse, FIFO/FEFO

### 3.6 Delivery & Route Management (TMS)
- Auto-plan `DO`s into zone routes (`RT-YYYYMM-XXXX`) by driver/vehicle
- Live stop statuses: `planned`, `out_for_delivery`, `delivered` (POD), `failed` (with reason), `rerouted`
- Auto re-route failed deliveries to next-day `RETRY ROUTE` (attempt `#2`, `#3`); attempt `#3` failure escalates to high-priority `SRV`
- Target: Driver Mobile PWA (photo POD + signature + GPS), map-based route optimization (OSRM / Google Maps), carrier APIs

### 3.7 AR, Credit Control, Billing, Cash/Transfer/Cheque & WHT
- Per-customer **Credit Limit**, **Terms (COD / Net 15/30/45/60)**, **Used AR**, **Available Credit**, **HOLD flag**
- **AR Aging Buckets:** `Current`, `1-30d`, `31-60d`, `61-90d`, `90+d`
- Automated **Dunning** reminders (T-3d, T+1d, T+7d, T+30d) + collection follow-up logs
- **Billing Notes (`BN`)** grouping multiple open invoices + printable A4
- **Receipts (`RC`)** supporting **Cash**, **Bank Transfer** (bank + slip ref), **Post-Dated Cheque (PDC)** (cheque no, bank, date, `pending_clear` → `cleared` / `bounced` restoring AR), and **WHT 0% / 1% / 3%** + printable A4
- Target: PromptPay QR / bank statement webhook reconciliation, Thai **e-Tax Invoice / e-Receipt**, ภ.ง.ด.3/53 export

### 3.8 AP & Double-Entry Accounting (GL)
- Auto `AP` bill from `HGRN` (including Input VAT 7%) + `PV` payment voucher
- VAT 7% summary: `Output VAT − Input VAT = Net VAT Payable`
- Balanced double-entry Journal (`Dr === Cr`) covering Cash, Bank, PDC Cheque, AR, Inventory, Input/Output VAT, WHT Receivable, AP, Sales Revenue, COGS
- Target: Full Chart of Accounts CRUD, Month-end/Year-end Period Close, **Trial Balance / P&L / Balance Sheet**, Bank Reconciliation

### 3.9 After-Sales, RMA & Printhead PM
- Post-delivery warranty/scan-quality checks, **RMA defect claims**, return-to-hub + replacement/CN
- **Reorder Reminders** & **Printhead PM schedules** driven by cumulative printed meters from `activeLABEL` telemetry

### 3.10 Master Data & Security (Production Target)
- Full CRUD: Customers, Credit Profiles, Suppliers, SKUs, Price Books, Vehicles/Drivers, Chart of Accounts
- **PostgreSQL** with ACID transactions (replace JSON prototype files)
- **Auth & RBAC** (Admin, Sales, Procurement, Warehouse, Driver, Accounting, Customer Portal)
- **Persistent Job Queue** (retry/backoff, dead-letter queue, LINE/Email alerts), HTTPS, backups, immutable audit log, PDPA compliance

---

## 4. Existing Prototype & Reference Files in This Repo

- **Client App (`activeLABEL` Studio):** `web/` (`web/src/telemetry.ts`, `web/src/editor/StartScreen.tsx`, `web/src/bridge.ts`)
- **Current ERP Prototype (`http://127.0.0.1:4180/`):**
  - `central-server/server.mjs` — HTTP API + printable A4 document renderers (`QT/PO/SPO/HGRN/INV/DO/GRN/BN/RC`)
  - `central-server/erp-ledger.mjs` — Inventory, AR, AP, PDC Cheque, WHT, Billing Notes, TMS Routes, Service Tickets, GL Journal
  - `central-server/automation-engine.mjs` — 11-rule Auto-Pilot engine + scheduler + execution log
  - `central-server/public/index.html`, `erp.css`, `app.js` — Control Tower + drill-down ERP shell
  - `central-server/data/*.json` — Local JSON data (`events.json`, `rfqs.json`, `erp.json`, `automation.json`)
- **Related Architecture Docs:** `MASTER_PLAN.md`, `docs/UI_STANDARDS.md`, `docs/LABEL_ERP_ARCHITECTURE.md`

---

## 5. Recommended Instructions When Handing This to Claude

1. **Design the PostgreSQL schema + event-driven state machine first** before writing UI pages.
2. **Treat `Control Tower` as the primary product** — every module must feed cleanly into the 7-stage Flow Map and Exceptions Queue.
3. **Keep every step testable in both `AUTO` and `MANUAL` modes** with full idempotency and immutable audit trails.
4. **Preserve strict telemetry privacy** (no label content, barcodes, serials, EPC/TID, images, or internal IPs).
5. **Do not build mock-only screens** — every button must persist state, update related ledgers (`Stock / AR / AP / GL`), and balance `Dr === Cr`.
