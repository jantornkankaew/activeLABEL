# Active 5 — Universal Auto-ID Platform

Version: 1.0 proposed | 2026-12-11
Status: Planning baseline; existing repository and hardware have not yet been audited.

## 1. Vision and business model
Build a free, unlimited, printer-independent, offline-first barcode and RFID label design and printing platform. Customers own their operational data and receive useful analytics, cost/TCO/ROI calculations, stock forecasts and procurement tools. Active 5 operates a B2B marketplace for labels, ribbons, RFID tags, printers, readers, parts and services, and may also participate as a transparently identified seller. Customers may buy from existing suppliers outside the marketplace. Revenue comes from direct sales, commissions, services and optional enterprise integrations, not mandatory core software licenses or telemetry.

## 2. Non-negotiable requirements
- Rust core/native service; shared Rust/WASM renderer where practical. Preserve existing working frontend and libraries unless an evidenced technical need warrants change.
- Free design and printing without limits on templates, printers or print quantity; no mandatory cloud login or telemetry for local functionality.
- Physical dimensions in mm; preserve source geometry and use versioned document schemas.
- Universal packed 1-bit raster is the default. No dependency on resident printer fonts or proprietary rendering engines.
- Preview and print originate from the same canonical raster, with actual printer dots/mm (X and Y), not nominal DPI assumptions. Support 203/300/600 DPI and custom profiles.
- Printer-specific commands and transports isolated behind capability-based adapters. No printer language in the document model.
- Bounded asynchronous queues, persistent local jobs, independent per-printer workers, and explicit uncertain delivery states.
- Never equate socket writes, transport ACK, spooler acceptance, estimated timing or RFID encode success with physical print completion.
- Customer analytics, cost and local inventory operate offline. Cloud outage must never block printing.
- Data minimization, optional independent telemetry and marketing permissions, customer-controlled export/deletion and transparent marketplace ranking.

## 3. Architecture
```text
Web UI / PWA (existing frontend)
  -> shared Rust/WASM document + render + barcode core
  -> authenticated local API
Rust local service (independent of browser)
  -> SQLite durable job queue + event ledger
  -> bounded raster workers -> optimizer -> per-printer flow controller
  -> printer adapters (ZPL, TSPL, others) -> TCP / USB / spooler
  -> RFID encode/verify adapters
  -> local analytics / cost / inventory / compatibility
  -> optional consent-aware sync outbox -> HTTPS cloud API
Cloud modular monolith (proposed Rust + PostgreSQL)
  -> organization / identity / catalog / compatibility / RFQ / orders
  -> customer portal / supplier portal / marketplace admin / BI
```
Suggested logical modules (not mandatory separate crates): label-document, raster-engine, font-engine, barcode-engine, quality-analyzer, print-engine, flow-controller, printer-abstraction, printer-adapters, rfid-core, rfid-engine, reader-adapters, usage-analytics, cost-engine, inventory-engine, compatibility-engine, local-database, sync-engine, shared-models. Start with modular monoliths rather than premature microservices. Suggested native async runtime Tokio, SQLite migrations, local API Axum if compatible, PostgreSQL cloud, Playwright UI tests. Audit dependencies, WASM compatibility and licenses before adopting new libraries.

## 4. Roadmap and backlog
Schedule is provisional: 90-day pilot, 12-month platform. No task is assumed missing or complete until repository audit. P0 critical; P1 major/customer value; P2 expansion.

### Phase 0 — Foundation (month 1, P0)
- ARC-001 audit existing source, feature status, dependencies and tests.
- ARC-002 establish module boundaries, Rust workspace and API contracts.
- ARC-003 versioned label document, printer capability and RFID data models.
- ARC-004 SQLite schemas, migrations, print/usage event ledger.
- ARC-005 offline/security/privacy architecture, CI and automated test foundation.
Gate: reusable modules identified; document independent of printer; event schema ready; offline architecture demonstrated.

### Phase 1 — Designer (months 1–2, P0)
- DES-001 physical page setup, margins, gap, rotation and multi-across labels.
- DES-002 text, 1D/2D barcode, images, lines, shapes, tables.
- DES-003 alignment, snapping, layers, grouping, undo/redo.
- DES-004 variable data, counters, serialization, date/time, formulas; CSV/Excel import; database connectors as supported.
- DES-005 GS1 AI validation, template management, import/export, autosave/recovery.
- DES-006 multilingual font shaping (including Thai), portable licensed font assets, missing-font warnings.
Gate: fixed and variable labels round-trip without layout loss; offline design; existing features preserved.

### Phase 2 — Raster and quality (months 1–3, P0)
- RAS-001 deterministic shared native/WASM rendering; golden bitmap fixtures.
- RAS-002 resolution profiles, live 203/300/600 DPI simulation, side-by-side comparison, dot grid, pixelated zoom, optional snapping without mutating source.
- RAS-003 packed 1-bit raster, explicit stride/bit order/polarity, threshold and image dithering; no dithering/interpolation for barcode modules.
- RAS-004 integer-dot module generation from encoded patterns, validate symbology/application dimensions and quiet zones; reject impossible layouts.
- RAS-005 thin lines, small glyphs, clipping, image resolution, decode tests and actionable object warnings.
Gate: canonical raster identical across supported rendering paths for fixtures; preview uses final raster; physical sample dimensions measured; decode is not ISO grading. Physical print appearance depends on media, heat, speed and hardware.

### Phase 3 — High-volume printing (months 2–3, P0)
- PRT-001 durable queue, local service, TCP raw printing, USB/spooler adapters.
- PRT-002 ZPL and TSPL adapters first; status polling, profile registry, simulator.
- PRT-003 bounded rendering/transmission, dual label/byte limits, transport backpressure, adaptive rate control.
- PRT-004 identical-label copy count, lossless compression, safe bitmap cropping, glyph/static/dynamic cache.
- PRT-005 pause/resume/cancel, crash recovery, unknown-state handling, duplicate protection.
- PRT-006 calibration/benchmark, concurrent printer isolation, diagnostic UI.
Gate: real 1,000/10,000 variable-label tests, no silent loss/duplication, bounded RAM, hardware fault tests, browser close/cloud outage independent printing. Target >=90% of measured hardware baseline throughput on equivalent workload, not a guarantee. Extend to 100,000 labels and 5–20 printers after validation.

#### Flow control specification
Feedback capabilities are independent flags, not assumptions based on brand:
- L3 completion feedback: correlate actual completion where supported.
- L2 buffer/queue feedback: pace by reliable buffer data.
- L1 ready/busy/error only: conservative calibrated pacing + status.
- L0 no feedback: transport backpressure and fixed conservative calibrated limits; explicit unverified progress.
Use actual payload bytes, uncompressed raster bytes, label count, host queue bytes and estimated workload as separate constraints. Initial prefill 1–2 labels only if supported by validated profile. Increase window only on reliable evidence; reduce on congestion; stop on known error or stale required status. A successful write is not evidence to increase window. A timer cannot prove buffer space or physical consumption; for blind printers use calibrated burst limits and operator checkpoints where needed. If even a single raster exceeds tested capability, reject or use supported banding rather than arbitrary splitting. Never interleave status commands inside binary payloads; serialize protocol operations and use timeouts. Keep independent worker per physical printer; coordinate exclusive ownership when possible.

Estimated mechanical time = (label pitch mm)/(speed IPS × 25.4); account for processing, acceleration, cutter/peel, calibration and RFID. Maintain estimated workload separately from confirmed progress. No guarantee against silent device failure for feedback-free hardware.

Optimize repeated consecutive identical labels using printer copy commands; preserve ordering and unique serialization. Compression only when supported by adapter; decompressed memory still matters. Static graphic caching optional, RAM preferred, bounded eviction and invalidation on reset; compositing must reproduce canonical raster exactly. Use full-raster fallback if unsupported.

Durable job states: pending, rendered, queued, sending, submitted, confirmed, unknown, failed, cancelled. Persist intent before transmission. Partial writes, crashes and disconnects can create uncertain outcomes; never blindly retry uncertain items. Operator reconciliation or trustworthy device feedback required. Cancellation may not remove already buffered jobs. Keep reprint audit trail and distinguish retry attempts from logical labels. No exactly-once physical guarantee without suitable feedback.

### Phase 4 — RFID (months 4–5, P1)
- RFID-001 RAIN UHF RFID object and nonprinting inlay overlay; tag/chip/pitch profiles.
- RFID-002 raw hex/ASCII, EPC encode/decode, GS1 TDS schemes SGTIN-96/198, SSCC, GRAI, GIAI; verify official test vectors and memory constraints.
- RFID-003 unified data binding between printed identifiers and EPC; durable serialization registry, namespace allocation across offline devices.
- RFID-004 Zebra/TSC print-and-encode adapters, read-after-write, calibration, memory viewer.
- RFID-005 VOID/retry policies, good/bad/unknown tag results, duplicate handling, benchmarks and compatibility records.
Gate: 1,000-tag batch, correct EPC test vectors, same identity as printed code, recovery without blind EPC reuse. Track encoding verification and print verification separately. Prevent irreversible lock/kill by default; require authorized explicit confirmation if implemented. External readers and RFID inventory deferred to expansion.

### Phase 5 — Customer analytics (months 3–5, P0 data foundation)
- ANA-001 record local events from first release; daily/monthly aggregates.
- ANA-002 volume by printer/template/site/department; media distance, ribbon estimates, reprints, errors, RFID yield and VOID rate.
- ANA-003 customer dashboard and CSV/Excel export; show observed vs estimated vs unknown, freshness and scope.
Gate: event reconciliation, no duplicate aggregation, no network dependency. Counts represent jobs through this app, not entire factory unless additional sources are verified.

### Phase 6 — Cost intelligence (months 5–6, P1)
- CST-001 effective-dated supply prices, cost per usable label / good RFID tag.
- CST-002 ribbon, hardware depreciation, printhead, maintenance, labor, energy, waste, downtime.
- CST-003 compare suppliers/materials/printers, what-if, 3/5-year TCO, ROI/payback, export.
Gate: tested formulas, units/currency/tax basis explicit; distinguish observed and assumed inputs; avoid double counting capex/depreciation and waste.

### Phase 7 — Supply and asset management (months 6–7, P1)
- SUP-001 supply SKU/spec/lot master, supplier master, purchase history.
- SUP-002 stock movements, estimated consumption, physical adjustments and reconciliation.
- SUP-003 safety stock, lead time, open orders, reorder point, forecast and shortage warnings.
- SUP-004 printer assets, maintenance history, warranty, preventive maintenance reminders.
- SUP-005 compatibility engine with verified/conditional/unknown/incompatible results.
Gate: inventory ledger reconciles to physical counts; estimated usage never silently becomes verified stock; compatibility claims backed by specs/test evidence.

### Phase 8 — Cloud and RFQ (months 7–8, P1)
- CLD-001 organization/accounts, roles, device registration, tenant isolation.
- CLD-002 optional telemetry/marketing permissions separately, local outbox, authenticated HTTPS idempotent sync, audit/retention/deletion.
- CLD-003 Active 5 catalog, product matching, RFQ with customer-reviewed payload, lead management.
- CLD-004 backups, restore drills, rate limits, security tests.
Gate: fully offline core remains available; duplicate upload does not double count; permission revocation blocks queued future sends; no sensitive label data in telemetry.

### Phase 9 — Open B2B marketplace (months 9–10, P1)
- MKT-001 verified supplier onboarding and standardized product specifications.
- MKT-002 compatibility search, multi-supplier RFQ, comparable landed cost/MOQ/lead time/quality.
- MKT-003 quote comparison, purchase approvals, PO, order tracking, receiving, quality feedback.
- MKT-004 supplier performance, transparent ranking, sponsored/Active 5 seller disclosure, dispute handling, commission policies.
Gate: suppliers only access their authorized RFQs/orders; customers can choose external suppliers; no misleading compatibility or price claims. Defer integrated payments/settlement until operational and legal requirements are reviewed.

### Phase 10 — BI and expansion (months 9–12, P2)
- BI-001 aggregate demand, installed base, customer segmentation and authorized sales opportunities.
- BI-002 capture rate, marketplace conversion, supplier performance and demand forecasts.
- BI-003 optional PEAK/CRM/ERP/WMS/MES integrations, enterprise print API.
- BI-004 internationalization, currencies/tax settings, external RFID reader adapters and later inventory applications.
Gate: tenant/privacy controls, data quality coverage, validated integrations; no raw customer production data in market analytics.

## 5. Data model
Local SQLite logical tables: organizations, sites, departments, printers, printer_profiles, printer_capabilities, printer_calibrations, label_templates, template_versions, print_jobs, print_job_items, print_events, rfid_encode_events, rfid_serial_registry, daily_usage, supply_items, supply_lots, inventory_movements, purchase_history, cost_profiles, maintenance_history, consent_records, sync_outbox.
Cloud PostgreSQL logical groups: organizations/users/installations, catalog/printer profiles, products/suppliers/price lists, compatibility tests, authorized usage aggregates, RFQs/quotes/PO/orders/transactions, supplier performance, permissions/audit.
Use stable IDs, schema versions, UTC timestamps plus local reporting date/timezone, effective-dated prices, explicit units, event IDs and idempotent aggregation. Snapshot job inputs/template version and renderer/profile version to support deterministic recovery. Store only necessary payloads locally with retention and access controls.

Usage aggregate fields: event_id, schema_version, organization_id, installation_id, pseudonymous printer_id, date, brand/model/dpi, media width/height/pitch/across/type, thermal method, ribbon specs, requested/submitted/estimated/confirmed/unknown quantities, reprints, estimated media meters, error counts, RFID good/bad/unknown and source/confidence. Null means unavailable, never zero by default. Keep physical attempts separate from logical label counts.

## 6. Cost and supply calculations
- Media distance ≈ physical rows fed × pitch_mm / 1000 + measured setup/calibration waste. Account for labels across, partial rows and actual feeds; use measured counters when available.
- Ribbon distance generally follows media advance for thermal transfer, adjusted for ribbon-save and waste; direct thermal uses no ribbon. Black coverage is not ribbon length.
- Cost per good label = relevant total cost / usable output; disclose denominator confidence. For per-attempt variable cost c and final yield y, expected variable cost per good item = c/y (y>0).
- Reorder point = expected demand during lead time + safety stock. Use inventory position (on-hand + inbound - allocated/backorders) and target stock/MOQ for order quantities. Forecast uncertainty and stock adjustments explicit.
- Payback = incremental cash investment / positive incremental monthly cash savings. TCO includes capex and recurring cash costs without duplicate depreciation; account for residual value, financing/tax/discounting if enabled.
- Label compatibility: dimensions, pitch, gap/mark, material, adhesive, core/roll diameter, width, across, environmental resistance.
- Ribbon: width/length/core, ink side, wax/resin type, head technology, media compatibility.
- RFID: chip/memory, inlay dimensions/position, pitch, substrate, region, application surface, verified printer/firmware/calibration/encoding yield. Do not claim equivalent products solely by chip model.

## 7. Privacy and security
Local-only by default: label templates, text/barcode payloads, serials, EPC/TID, raw images/rasters, production records, credentials, internal IPs and private costs. Never send these through telemetry. Optional aggregate usage sharing and optional direct marketing separately authorized; no penalty for refusal. Explain purpose, fields, recipients, retention, withdrawal and deletion; obtain authorized company approval as appropriate. Send RFQ only after customer reviews payload and recipients. Supplier gets only necessary RFQ/order fields; never competitor quotes/private consumption unless explicitly authorized for a specific purpose. Aggregate market statistics with safeguards against reidentification, especially small cohorts. Review applicable privacy, contractual and marketplace requirements before launch.
Local API must authenticate clients, restrict origins, bind loopback by default, protect against CSRF/DNS rebinding and validate printer destinations; remote LAN mode requires explicit secure configuration. Signed updates, dependency/license review, secret storage, least privilege, tenant isolation, audit logs and backup/restore. Sync must be asynchronous, bounded, retry with backoff, idempotent, and never block print path.

## 8. UI and offline boundary
Menu: Overview, Label Designer, My Templates, Print Center, RFID Center, Usage Analytics, Cost & ROI, My Supplies, My Printers, Maintenance, Marketplace, RFQ, Orders, Suppliers, Data Sources, Settings, Privacy & Data, Help/Diagnostics.
Offline: design/render/print/encode, local history/analytics/cost/stock/forecast, cached catalog (mark stale), draft RFQ. Online: live pricing, submission of RFQ/PO, cloud accounts/market analytics. Explicit approval before queued commercial requests are sent; no automatic purchasing. Customer can export data without connecting to cloud.

## 9. QA and release gates
Simulator must model small receive buffers, slow processing, missing/delayed/malformed status, partial writes, disconnects, power loss, paper/ribbon out, RFID failures. Test native/WASM golden raster, barcode module dimensions and decode, physical labels with verifier where appropriate, 1k/10k variable batches, identical copies, memory bounds, slow printers, concurrent printers, recovery, unknown state, EPC uniqueness, cloud outage, privacy payload allowlist, sync duplication, cost/inventory fixtures. Test actual Zebra/TSC 203/300/600 models as available; confirm model-specific capabilities from manuals and hardware. No fabricated benchmark results. Track hardware model/firmware/transport/media/speed/DPI and exact test evidence. Release only after required tests pass; document gaps and unresolved limitations.

## 10. First 90 days
| Week | Deliverable |
|---|---|
| 1 | Repository audit, baseline tests, architecture decisions |
| 2 | Versioned document, printer profile, durable job/event schema |
| 3 | Designer foundation and feature preservation |
| 4 | Variable data/serialization and template portability |
| 5 | Shared Rust raster, golden fixtures |
| 6 | DPI preview, grid and comparison |
| 7 | Quality validation and decode tests |
| 8 | Local service, queue, ZPL/TSPL TCP integration |
| 9 | Bounded streaming, compression/copies/crop |
| 10 | Status/flow control, recovery and simulator fault tests |
| 11 | Physical printer tests and 1k/10k benchmarks |
| 12 | Pilot packaging, local usage logs, docs, critical fixes |
| 13 | Contingency and pilot acceptance review |

Release gates: M1 foundation; M2 designer alpha; M3 printing pilot v0.5; M5 RFID/analytics; M6 v1.0 professional free; M8 v1.5 supply/RFQ; M10 marketplace beta; M12 v2.0 marketplace. Adjust after audit based on staffing, code maturity and hardware availability.

## 11. Business metrics and operations
Primary KPIs: monthly active companies (defined activity within reporting month), customer cost savings (comparable baseline and verified/estimated distinction), marketplace net revenue (accounting basis documented). Drivers: active printers, retention, print volume, RFQ-to-order conversion, GMV, direct sales, commission, supply capture rate. Guardrails: print reliability, telemetry coverage/freshness, privacy incidents, complaint rate. Do not present opted-in installed base as overall market share. Forecasts are scenarios until validated; GMV is not revenue and gross margin/commission are not net profit.

## 12. Risks and definition of done
Critical risks: scope creep, silent lost/duplicate print, buffer overflow, wrong barcode dimensions, EPC duplication, unverified compatibility, data leakage and AI regression. Mitigation: phased gates, bounded queues, unknown state, golden fixtures, hardware tests, authorization and local-first data, documented adapters. Every task requires acceptance criteria, relevant tests, regression checks, error handling, migration compatibility, security review, documentation and known limitations. Hardware-dependent claims require physical evidence. No full rewrite without explicit approval.
