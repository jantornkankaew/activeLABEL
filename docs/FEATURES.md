# Feature Catalog & AI (MCP / CLI) Coverage Map — Active 5

Last Updated: 2026-12-11
Reference: `MASTER_PLAN.md` (v1.0) & `docs/TASKS.md`

Status Legend:
- **Done**: Implemented and unit-tested
- **Partial**: Core logic implemented; remaining sub-features noted
- **Planned**: Not yet implemented; target crate/module and future CLI/MCP surface defined

---

## 1. Phase 0 — Foundation & Security (P0)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-ARC-01` | Repo audit, gap analysis, backlog, progress docs | Done | `docs/` | — | — |
| `F-ARC-02` | Physical units (`Mm`, `Dots`), `DpiProfile` (X/Y dots/mm), `SchemaVersion` | Done | `shared-models` | — | — |
| `F-ARC-03` | Versioned printer-independent `LabelDocument` + serde JSON | Done | `label-document` | `validate --doc` (Done) | `validate_label_document` (Done) |
| `F-ARC-04` | Capability-based `PrinterProfile` & `FeedbackLevel` (L0–L3) | Done | `printer-abstraction` | `printer list/inspect` (Planned) | `list_printers` (Planned) |
| `F-ARC-05` | SQLite schema, reversible migrations, durable job & event ledger | Done | `local-database`, `migrations/` | `db migrate` (Done) | — |
| `F-ARC-06` | Local API security (loopback, bearer auth, Host/Origin, telemetry allowlist) | Done | `local-api`, `docs/PRIVACY.md` | `privacy status/set-consent` (Planned) | `get_privacy_status` (Planned) |

---

## 2. Phase 1 — Label Designer & Fonts (P0)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-DES-01` | Offline PWA shell, physical mm page setup, multi-across, `sw.js` | Partial | `web/` | — | — |
| `F-DES-02` | Objects: Text, 1D/2D Barcode, Image, Line, Shape, Table, RFID Inlay | Partial | `label-document`, `web/` | `doc create/add-element` (Planned) | `create_label_document` (Planned) |
| `F-DES-03` | Undo/Redo, layers, alignment, snapping, grouping | Partial | `web/` | — | — |
| `F-DES-04` | Variable data, counters/serialization, CSV/Excel import, formulas, DB | Partial | `web/`, `label-document` | `batch preview --csv` (Planned) | `preview_variable_batch` (Planned) |
| `F-DES-05` | GS1 AI validation, JSON template import/export, autosave | Done | `web/` | `gs1 validate` (Planned) | `validate_gs1_ai` (Planned) |
| `F-DES-06` | Portable font registry, missing-font warnings, Thai cluster segmentation | Partial | `font-engine` | `fonts list/check` (Planned) | `check_fonts` (Planned) |

---

## 3. Phase 2 — Canonical 1-Bit Raster & Quality (P0)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-RAS-01` | Deterministic packed 1-bit raster (`MsbFirst`/`LsbFirst`, polarity, stride) | Partial | `raster-engine` | `render --doc --dpi --lang` (Done) | `render_zpl_or_tspl` (Done) |
| `F-RAS-02` | Side-by-side 203/300/600 DPI simulation without mutating source mm | Done | `raster-engine` | `simulate-dpi` (Done) | `simulate_dpi_comparison` (Done) |
| `F-RAS-03` | Image threshold, Floyd-Steinberg & Atkinson dithering (never barcodes) | Done | `raster-engine` | — | — |
| `F-RAS-04` | Integer-dot 1D (Code128B, EAN-13) & 2D matrix + quiet-zone validation | Partial | `barcode-engine` | `barcode check` (Planned) | `validate_barcode` (Planned) |
| `F-RAS-05` | Quality diagnostics (thin line, small text, sub-dot, clipping, decode check) | Partial | `quality-analyzer` | `validate --doc --dpi` (Done) | `validate_label_document` (Done) |

---

## 4. Phase 3 — High-Volume Printing & Flow Control (P0)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-PRT-01` | Local HTTP daemon (`127.0.0.1:47555`) & bounded TCP/writer print engine | Done | `local-service`, `print-engine` | `service start` (Planned) | `submit_print_job` (Planned) |
| `F-PRT-02` | ZPL (`^GFA`) & TSPL (`BITMAP`) capability adapters + TCP fault simulator | Partial | `printer-adapters`, `printer-simulator` | `printer test-sim` (Planned) | `simulate_print_run` (Planned) |
| `F-PRT-03` | Per-printer L0–L3 flow controller, dual label/byte limits, pacing | Partial | `flow-controller` | `printer status` (Planned) | `get_printer_flow_status` (Planned) |
| `F-PRT-04` | Consecutive copy grouping & safe bitmap cropping (+ lossless compression) | Partial | `printer-adapters`, `raster-engine` | — | — |
| `F-PRT-05` | Cancel, reconcile `unknown` state (no blind retry), reprint audit trail | Done | `local-database`, `local-service` | `job cancel/reconcile` (Done) | `cancel_print_job`, `reconcile_unknown_job` (Done) |
| `F-PRT-06` | 1k/10k simulator benchmarks & physical Zebra/TSC hardware verification | Deferred | `print-engine`, `docs/TEST_PLAN.md` | `benchmark run` (Planned) | — |

---

## 5. Phase 4 — RAIN UHF RFID (P1)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-RFID-01` | Non-printing RFID inlay overlay & tag/chip/pitch profiles | Partial | `label-document` | `rfid profiles` (Planned) | `list_rfid_profiles` (Planned) |
| `F-RFID-02` | GS1 TDS EPC encode/decode (SGTIN-96/198, SSCC, GRAI, GIAI) + test vectors | Partial (SGTIN-96 & SSCC-96 done; SGTIN-198/GRAI/GIAI pending) | `rfid-core` | `rfid encode-sgtin96 / decode-sgtin96` (Done) | `encode_sgtin96`, `decode_sgtin96` (Done) |
| `F-RFID-03` | Unified printed-ID ↔ EPC binding & offline serial namespace registry | Done | `rfid-core`, `local-database` | `rfid allocate-epc` (Planned) | `allocate_epc_range` (Planned) |
| `F-RFID-04` | Zebra/TSC print-and-encode adapters, read-after-write, VOID/retry policies | Planned | `rfid-engine`, `printer-adapters` | `rfid verify` (Planned) | `reconcile_rfid_event` (Planned) |

---

## 6. Phase 5 — Customer Analytics (P0 Foundation / P1 UI)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-ANA-01` | Idempotent `print_events`, `daily_usage` (`NULL` preserved), offline CSV export | Done | `usage-analytics`, `local-database` | `analytics export` (Done) | `export_usage_csv` (Done) |
| `F-ANA-02` | Volume by printer/template/site/dept, media meters, ribbon, VOID rate | Planned | `usage-analytics` | `analytics summary` (Planned) | `get_usage_summary` (Planned) |
| `F-ANA-03` | Offline Analytics dashboard & Excel export in PWA | Planned | `web/` | — | — |

---

## 7. Phase 6 — Cost Intelligence (P1)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-CST-01` | Effective-dated supply prices, cost per usable label / good RFID tag (`c/y`) | Done | `cost-engine` | `cost calc-label` (Done) | `calculate_unit_cost` (Done) |
| `F-CST-02` | Ribbon, depreciation, printhead, maintenance, labor, energy, waste, downtime | Done | `cost-engine` | `cost profile` (Planned) | `compare_tco_roi` (Done) |
| `F-CST-03` | 3/5-year TCO, ROI/payback, supplier/printer what-if comparison | Done | `cost-engine`, `web/` | `cost compare-tco` (Planned) | `compare_tco_roi` (Done) |

---

## 8. Phase 7 — Supply, Asset & Compatibility Management (P1)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-SUP-01` | Supply SKU/spec/lot master, supplier master, purchase history | Planned | `inventory-engine` | `supply list/add` (Planned) | `list_supplies` (Planned) |
| `F-SUP-02` | Stock movements, estimated consumption vs physical reconciliation | Done | `inventory-engine` | `supply reconcile` (Planned) | `reconcile_stock` (Planned) |
| `F-SUP-03` | Safety stock, lead time, reorder point (`demand_lt + safety_stock`), shortage alerts | Done | `inventory-engine` | `supply forecast` (Planned) | `get_reorder_alerts` (Done) |
| `F-SUP-04` | Printer assets, warranty, maintenance history & reminders | Planned | `inventory-engine` | `asset maintenance` (Planned) | `list_maintenance_due` (Planned) |
| `F-SUP-05` | Compatibility engine (`verified` / `conditional` / `unknown` / `incompatible`) | Done | `compatibility-engine` | `compat check` (Done) | `check_media_compatibility` (Done) |

---

## 9. Phase 8–10 — Cloud, RFQ, Open B2B Marketplace & BI (P1–P2)

| ID | Feature | Status | Module / Crate | Planned CLI (`active5 ...`) | Planned MCP Tool |
|---|---|---|---|---|---|
| `F-CLD-01` | Consent-aware sync outbox, customer-reviewed RFQ draft/submit | Done | `sync-engine`, `local-api` | `rfq draft/review` (Planned) | `draft_rfq_payload` (Done) |
| `F-CLD-02` | Cloud Rust+PostgreSQL modular monolith (orgs, catalog, RFQ, orders) | Planned | `cloud/` | — | — |
| `F-MKT-01` | Verified supplier onboarding, multi-supplier RFQ, quote comparison, PO, ranking | Planned | `cloud/`, `web/` | — | — |
| `F-BI-01` | Aggregate demand BI, ERP/WMS/MES integrations, i18n, external RFID readers | Planned | `cloud/`, `reader-adapters` | — | — |
