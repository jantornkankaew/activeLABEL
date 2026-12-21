# Progress Log — Active 5 Universal Auto-ID Platform

## 2026-12-11 — `ARC-001`: Repository Audit & Baseline Documentation
- **Task ID**: `ARC-001`
- **Scope**: Inspect repository structure, git status, toolchain baseline, map features against `MASTER_PLAN.md`, produce 90-day dependency-aware backlog, and initialize `docs/` records.
- **Files Changed**:
  - `docs/GAP_ANALYSIS.md` (created)
  - `docs/TASKS.md` (created)
  - `docs/PROGRESS.md` (created)
  - `docs/KNOWN_ISSUES.md` (created)
- **Decisions & Assumptions**:
  - Repository is greenfield (only `AGENTS.md` and `MASTER_PLAN.md` present); therefore all `MASTER_PLAN.md` features are recorded as Missing rather than inferred.
  - Recommended `ARC-002` (Rust workspace, module boundaries, and test skeleton) as the first bounded P0 implementation task.
  - No Git repository was initialized autonomously in this audit step so `AGENTS.md` preservation rules are respected until the user confirms or `ARC-002` begins.
- **Test Commands & Actual Results**:
  - `git status`: `fatal: not a git repository (or any of the parent directories): .git`
  - `rustc --version`: `rustc 1.98.0 (88d9e12ae 2026-08-18)`
  - `cargo --version`: `cargo 1.98.0 (797e8a9bc 2026-08-05)`
  - `node --version`: `v26.7.0`
  - `which wasm-pack`: `wasm-pack not found`
  - Baseline unit/integration tests: None run (no manifests or test suites exist yet).
- **Remaining Risks**:
  - No physical Zebra/TSC printers or RFID readers available in current environment; hardware acceptance (`PRT-006`, Phase 4) will require physical test sessions.
  - `wasm-pack` is not installed for WASM packaging.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `ARC-002` — Establish Rust workspace, core module boundaries, and CI/test skeleton.

## 2026-12-11 — `ARC-002`: Rust Workspace, Module Boundaries & Test Skeleton
- **Task ID**: `ARC-002`
- **Scope**: Initialize Git + `.gitignore`, scaffold Cargo workspace (`shared-models`, `label-document`, `printer-abstraction`) with `#![forbid(unsafe_code)]`, printer-independent physical mm units, capability-based printer abstraction, and unit tests.
- **Files Changed**:
  - `.gitignore` (created)
  - `Cargo.toml` (created)
  - `crates/shared-models/Cargo.toml`, `crates/shared-models/src/lib.rs` (created)
  - `crates/label-document/Cargo.toml`, `crates/label-document/src/lib.rs` (created)
  - `crates/printer-abstraction/Cargo.toml`, `crates/printer-abstraction/src/lib.rs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (updated)
- **Decisions & Assumptions**:
  - Used pure Rust `std` with zero external crate dependencies for the initial foundation crates so the workspace builds and tests cleanly offline without requiring network crate fetches; `serde` / `sqlx` / `rusqlite` will be evaluated in `ARC-003` / `ARC-004`.
  - Kept `shared-models` and `label-document` free of OS/IO and printer-language types so they remain WASM-compatible.
- **Test Commands & Actual Results**:
  - `git init`: `Initialized empty Git repository in /Users/jantorn/Documents/activeLabelv2/.git/`
  - `cargo test --workspace`: Exit 0 — 6 passed, 0 failed (`label_document`: 2 passed, `printer_abstraction`: 2 passed, `shared_models`: 2 passed).
- **Remaining Risks**:
  - Serialization (`serde`), SQLite schema (`ARC-004`), and WASM target compilation (`wasm-pack` missing) are not yet wired.
  - No physical printer hardware attached for verification.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `ARC-003` — Versioned label document, printer profile, and capability schemas (including RFID data model & JSON/versioned round-trip tests).

## 2026-12-11 — `ARC-003`, `ARC-004`, `ARC-005`, `RAS-001` (Core): Foundation & 1-Bit Raster Core
- **Task IDs**: `ARC-003`, `ARC-004`, `ARC-005`, `RAS-001` (native core)
- **Scope**:
  - `ARC-003`: Added `serde`/`serde_json`, full `LabelElement` variants (Text, Barcode, Image, Line, Shape, Table, RfidInlay), `PrinterProfile`, `RfidCapabilities`, and JSON round-trip tests.
  - `ARC-004`: Created SQLite schema (`migrations/0001_initial_up.sql` & `0001_initial_down.sql`), `crates/local-database`, reversible migrations, unknown-state retry guard, and idempotent `print_events` ledger.
  - `ARC-005`: Created `crates/local-api` security boundary (loopback default, constant-time bearer auth, Host/Origin DNS-rebinding/CSRF checks, telemetry allowlist) and `docs/PRIVACY.md`.
  - `RAS-001` (native core): Created `crates/raster-engine` with explicit `BitOrder`, `Polarity`, stride, `MAX_RASTER_BUFFER_BYTES`, golden FNV-1a hash fixture, and non-printing RFID overlay exclusion.
- **Files Changed**:
  - `Cargo.toml` (updated)
  - `crates/shared-models/Cargo.toml`, `crates/shared-models/src/lib.rs` (updated)
  - `crates/label-document/Cargo.toml`, `crates/label-document/src/lib.rs` (updated)
  - `crates/printer-abstraction/Cargo.toml`, `crates/printer-abstraction/src/lib.rs` (updated)
  - `migrations/0001_initial_up.sql`, `migrations/0001_initial_down.sql` (created)
  - `crates/local-database/Cargo.toml`, `crates/local-database/src/lib.rs` (created)
  - `crates/local-api/Cargo.toml`, `crates/local-api/src/lib.rs` (created)
  - `docs/PRIVACY.md` (created)
  - `crates/raster-engine/Cargo.toml`, `crates/raster-engine/src/lib.rs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (updated)
- **Decisions & Assumptions**:
  - Used `rusqlite` linking system SQLite3 on macOS for fast offline compilation.
  - `RAS-001` is marked Partial until `wasm32-unknown-unknown` / `wasm-pack` target compilation is verified.
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **14 passed, 0 failed** (`label_document`: 3, `local_api`: 3, `local_database`: 2, `printer_abstraction`: 2, `raster_engine`: 2, `shared_models`: 2).
- **Remaining Risks**:
  - `wasm-pack` not installed; WASM target build not yet verified.
  - Barcode (`RAS-004`), font shaping (`DES-006`), local print service (`PRT-001`), ZPL/TSPL adapters & simulator (`PRT-002`), and web UI (`DES-001`) are still pending.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `PRT-001` + `PRT-002` (Local print service, durable queue, TCP raw transport, ZPL/TSPL adapters & fault simulator) or `RAS-004` (Integer-dot 1D/2D barcode generator).

## 2026-12-11 — `RAS-004`, `PRT-001`, `PRT-002` (Partial): Barcode Engine, ZPL/TSPL Adapters, Simulator & Print Engine
- **Task IDs**: `RAS-004` (1D core), `PRT-001` (core print-engine), `PRT-002` (ZPL/TSPL adapters + TCP simulator)
- **Scope**:
  - `RAS-004`: Created `crates/barcode-engine` with Code 128B encoder, EAN-13 check-digit validator, integer-dot 1D rasterizer, and 10x quiet-zone / `< 1 dot` narrow-bar rejection.
  - `PRT-002`: Created `crates/printer-adapters` (`ZplAdapter` `^GFA` + `TsplAdapter` `BITMAP`, honoring `max_raster_bytes`, `supports_copy_command`, bit order, polarity) and `crates/printer-simulator` (TCP fault-injecting simulator).
  - `PRT-001`: Created `crates/print-engine` with chunked `AsyncWrite` + `TcpStream` sender persisting `Sending -> Submitted` (never `Confirmed`) and `Unknown` on disconnect/timeout.
- **Files Changed**:
  - `Cargo.toml` (updated to 10 workspace crates)
  - `crates/barcode-engine/Cargo.toml`, `crates/barcode-engine/src/lib.rs` (created)
  - `crates/printer-adapters/Cargo.toml`, `crates/printer-adapters/src/lib.rs` (created)
  - `crates/printer-simulator/Cargo.toml`, `crates/printer-simulator/src/lib.rs` (created)
  - `crates/print-engine/Cargo.toml`, `crates/print-engine/src/lib.rs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (updated)
- **Decisions & Assumptions**:
  - Separated `send_payload_with_writer<W: AsyncWrite>` from `send_job_over_tcp` so deterministic state-machine tests run in sandboxed environments without requiring loopback TCP socket permissions.
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **19 passed, 0 failed** across all 10 crates (`barcode_engine`: 3, `label_document`: 3, `local_api`: 3, `local_database`: 2, `print_engine`: 2, `printer_abstraction`: 2, `printer_adapters`: 2, `printer_simulator`: 0, `raster_engine`: 2, `shared_models`: 2).
- **Remaining Risks**:
  - Sandbox blocks loopback TCP `bind`/`connect` (`os error 1`), so `printer-simulator` live socket integration was not executed inside the sandbox.
  - 2D barcodes (QR/DataMatrix), `font-engine` (Thai shaping), `flow-controller` (L0–L3), `local-service` HTTP daemon, and `web/` UI remain to be implemented.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `PRT-003` (`crates/flow-controller` L0–L3 pacing & bounded queues) or `ANA-001` (`crates/usage-analytics` offline event aggregation).

## 2026-12-11 — `PRT-003`, `ANA-001`, `RAS-005`, `local-service`: Flow Control, Offline Analytics, Quality Analyzer & Axum API
- **Task IDs**: `PRT-003` (core), `ANA-001` (Done), `RAS-005` (core), `PRT-001` (`local-service` HTTP router)
- **Scope**:
  - `PRT-003`: Created `crates/flow-controller` implementing L0–L3 feedback window rules, dual label/byte limits, congestion/error halt, and mechanical time estimation.
  - `ANA-001`: Created `crates/usage-analytics` for offline SQLite daily usage aggregation (`NULL` preserved when unavailable) and CSV export.
  - `RAS-005`: Created `crates/quality-analyzer` for actionable thin-line, small-text, sub-dot barcode, and clipping diagnostics.
  - `PRT-001`: Created `crates/local-service` with Axum router (`/health`, `/v1/documents/validate`, `/v1/analytics/export.csv`) enforcing `LocalApiSecurityConfig` bearer/Host/Origin checks.
- **Files Changed**:
  - `Cargo.toml` (updated to 14 workspace crates)
  - `crates/flow-controller/Cargo.toml`, `crates/flow-controller/src/lib.rs` (created)
  - `crates/usage-analytics/Cargo.toml`, `crates/usage-analytics/src/lib.rs` (created)
  - `crates/quality-analyzer/Cargo.toml`, `crates/quality-analyzer/src/lib.rs` (created)
  - `crates/local-service/Cargo.toml`, `crates/local-service/src/lib.rs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **24 passed, 0 failed** across all 14 workspace crates (`barcode_engine`: 3, `flow_controller`: 3, `label_document`: 3, `local_api`: 3, `local_database`: 2, `local_service`: 1, `print_engine`: 2, `printer_abstraction`: 2, `printer_adapters`: 2, `printer_simulator`: 0, `quality_analyzer`: 1, `raster_engine`: 2, `shared_models`: 2, `usage_analytics`: 1).
- **Remaining Risks**:
  - `font-engine` (Thai shaping, `DES-006`), 2D barcodes (QR/DataMatrix), `web/` PWA Designer (`DES-001`..`DES-005`), and physical Zebra/TSC printer verification (`PRT-006`) remain to be built/verified.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `DES-006` (`crates/font-engine` Thai/multilingual shaping) or `DES-001` (`web/` PWA Label Designer shell).

## 2026-12-11 — `DES-006`, `DES-001` (Core): Font Engine & Offline PWA Label Designer Shell
- **Task IDs**: `DES-006` (core), `DES-001` (PWA shell)
- **Scope**:
  - `DES-006`: Created `crates/font-engine` with `FontRegistry` (portable font license/asset tracking + missing-font warnings), Thai combining-mark cluster segmentation, and physical mm width estimation.
  - `DES-001`: Created `web/` offline-first PWA shell (`index.html`, `manifest.webmanifest`, `sw.js`, `src/designer.js`, `src/app.js`, `src/styles.css`, `test/smoke.test.mjs`) with mm page controls, 203/300/600 DPI pixelated preview, non-printing RFID overlay toggle, and localStorage autosave.
- **Files Changed**:
  - `Cargo.toml` (updated to 15 workspace crates)
  - `crates/font-engine/Cargo.toml`, `crates/font-engine/src/lib.rs` (created)
  - `web/package.json`, `web/manifest.webmanifest`, `web/sw.js`, `web/index.html`, `web/src/designer.js`, `web/src/app.js`, `web/src/styles.css`, `web/test/smoke.test.mjs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **27 passed, 0 failed** across 15 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **3 passed, 0 failed**.
- **Remaining Risks**:
  - Glyph bitmap rasterization (`DES-006`), WASM binding into `web/` (`RAS-001`), 2D barcodes (`RAS-004`), and physical Zebra/TSC hardware verification (`PRT-006`) remain open.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `DES-002` + `RAS-001` WASM bridge (wiring `raster-engine` + `barcode-engine` into `web/` via WASM, plus 2D QR/DataMatrix).

## 2026-12-11 — `RAS-003`, `RAS-004` (2D), `PRT-001` (Daemon), `PRT-004` (Copy Batching)
- **Task IDs**: `RAS-003` (Done), `RAS-004` (2D matrix core), `PRT-001` (Done), `PRT-004` (copy batching)
- **Scope**:
  - `RAS-003`: Added `dither_grayscale_image` (`Threshold`, `FloydSteinberg`, `Atkinson`) to `crates/raster-engine` strictly for raster images (never barcodes).
  - `RAS-004`: Added `render_2d_matrix_on_raster` to `crates/barcode-engine` enforcing integer-dot square modules and 4-module quiet zones.
  - `PRT-004`: Added `group_consecutive_identical_labels` to `crates/printer-adapters` (uses copy runs only when `supports_copy_command` is true).
  - `PRT-001`: Added `crates/local-service/src/main.rs` standalone daemon entrypoint binding `127.0.0.1:47555` with SQLite migrations.
- **Files Changed**:
  - `crates/raster-engine/src/lib.rs` (updated)
  - `crates/barcode-engine/src/lib.rs` (updated)
  - `crates/printer-adapters/src/lib.rs` (updated)
  - `crates/local-service/src/main.rs` (created)
  - `docs/TASKS.md`, `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **30 passed, 0 failed** across 15 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **3 passed, 0 failed**.
- **Remaining Risks**:
  - Physical Zebra/TSC hardware verification (`PRT-006`), `wasm-pack` WASM build, full `web/` object editing (`DES-002`..`DES-005`), and Phase 4+ RFID/Cost/Supply/Marketplace remain pending.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: `DES-002`..`DES-005` (Interactive object editing, variable data/CSV, and template import/export in `web/`) + `RAS-001` WASM bridge.

## 2026-12-11 — `DES-002`..`DES-005` (`web/`): Undo/Redo, Variable CSV, GS1 AI & Template Export/Import
- **Task IDs**: `DES-002` (partial), `DES-003` (partial), `DES-004` (partial), `DES-005` (Done)
- **Scope**:
  - Upgraded `web/src/designer.js`, `web/src/app.js`, `web/index.html`, and `web/test/smoke.test.mjs` with `DesignerStore` (undo/redo), `parseCsvRows`, non-mutating `resolveElementValue`, `validateGs1Ai`, `exportDocumentJson`/`importDocumentJson`, 5mm dot-grid toggle, and layer list.
  - Checked `rustup target list --installed`: `aarch64-apple-darwin`, `x86_64-pc-windows-gnu` (`wasm32-unknown-unknown` not installed yet).
- **Files Changed**:
  - `web/src/designer.js`, `web/src/app.js`, `web/index.html`, `web/test/smoke.test.mjs` (updated)
  - `docs/TASKS.md`, `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **30 passed, 0 failed** across 15 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **6 passed, 0 failed**.
- **Remaining Risks**:
  - `wasm32-unknown-unknown` target and `wasm-pack` are not installed on the host, so `web/` preview currently uses JS Canvas parity until WASM binding is enabled.
  - Physical Zebra/TSC hardware verification (`PRT-006`) remains unverified.
- **Hardware Verification Status**: Not applicable / No hardware connected.
- **Next Recommended Task**: Install `wasm32-unknown-unknown` + `wasm-pack` for `RAS-001` WASM bridge, or add `PRT-005` pause/resume/cancel & reprint audit trail endpoints in `local-service`.

## 2026-12-11 — `PRT-005`, `RAS-002`, `PRT-004` (Cropping), `DES-004` (Counters/Multi-Across)
- **Task IDs**: `PRT-005` (Done), `RAS-002` (Done), `PRT-004` (cropping added), `DES-004` (counters + multi-across)
- **Scope**:
  - `PRT-005`: Added `cancel_job`, `reconcile_unknown_job`, `create_reprint_job` (with reprint audit trail) in `crates/local-database`, and `/v1/jobs/{id}/cancel` + `/v1/jobs/{id}/reconcile` endpoints in `crates/local-service`.
  - `RAS-002` & `PRT-004`: Added `simulate_dpi_comparison` (203/300/600 DPI non-mutating comparison) and `crop_to_non_empty_bounds` in `crates/raster-engine`.
  - `DES-004` / `DES-001`: Added `formatCounter` and `computeMultiAcrossOffsetsMm` in `web/src/designer.js` + tests in `web/test/smoke.test.mjs`.
- **Files Changed**:
  - `crates/local-database/src/lib.rs`, `crates/local-service/Cargo.toml`, `crates/local-service/src/lib.rs` (updated)
  - `crates/raster-engine/src/lib.rs` (updated)
  - `web/src/designer.js`, `web/test/smoke.test.mjs` (updated)
  - `docs/TASKS.md`, `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **32 passed, 0 failed** across 15 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **7 passed, 0 failed**.
- **Remaining Risks**:
  - Physical Zebra/TSC hardware testing (`PRT-006`) deferred per user instruction until software is complete.
  - Phase 4+ (RFID, Cost/TCO, Supply/Asset, Cloud/RFQ, Marketplace, BI) not yet started.
- **Hardware Verification Status**: Deferred (user requested software completion first).
- **Next Recommended Task**: Connect `web/` UI to `local-service` HTTP endpoints (`/health`, `/v1/documents/validate`, `/v1/analytics/export.csv`) and add `Print Center` + `Usage Analytics` views in `web/`, or start Phase 4 RFID core (`crates/rfid-core` GS1 TDS EPC encode/decode).

## 2026-12-11 — `ARC-002+` (CLI & MCP): AI-Controllable CLI (`active5`) & MCP Stdio Server (`active5-mcp`)
- **Scope**:
  - Created `crates/active5-mcp`: Model Context Protocol JSON-RPC 2.0 stdio server exposing `validate_label_document`, `simulate_dpi_comparison`, `export_usage_csv`, `cancel_print_job`, and `reconcile_unknown_job`.
  - Created `crates/active5-cli`: Unified `active5` CLI binary (`validate`, `simulate-dpi`, `db migrate`, `analytics export`, `job cancel`, `job reconcile`, `mcp`) with JSON output for AI agents and operators.
  - Documented the complete 17-crate + PWA + CLI + MCP architecture in `docs/ARCHITECTURE.md`.
- **Files Changed**:
  - `Cargo.toml` (updated to 17 workspace crates)
  - `crates/active5-mcp/Cargo.toml`, `crates/active5-mcp/src/lib.rs` (created)
  - `crates/active5-cli/Cargo.toml`, `crates/active5-cli/src/lib.rs`, `crates/active5-cli/src/main.rs` (created)
  - `docs/ARCHITECTURE.md` (created)
  - `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **34 passed, 0 failed** across 17 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **7 passed, 0 failed**.
- **Remaining Risks**:
  - Additional MCP/CLI tools for print submission, RFID encoding (Phase 4), and Cost/Supply (Phase 6–7) will be added as those phases are built.
  - Physical Zebra/TSC hardware verification (`PRT-006`) deferred until software completion.
- **Hardware Verification Status**: Deferred.
- **Next Recommended Task**: Connect `web/` UI to `local-service` HTTP API or scaffold Phase 4 (`crates/rfid-core`) + Phase 6 (`crates/cost-engine`) into the workspace, CLI, and MCP toolset.

## 2026-12-11 — Phase 4, 6, 7, 8 Core Crates: `rfid-core`, `cost-engine`, `inventory-engine`, `compatibility-engine`, `sync-engine`
- **Scope**:
  - `rfid-core`: GS1 SGTIN-96 & SSCC-96 encode/decode, `rfid_serial_registry` duplicate EPC guard, explicit authorization guard for irreversible lock/kill.
  - `cost-engine`: Media/ribbon distance formulas, `c/y` good-item cost, cash-based TCO (no double-counted depreciation), ROI payback.
  - `inventory-engine`: Inventory position, reorder point, physical reconciliation keeping estimated usage separate.
  - `compatibility-engine`: `Verified | Conditional | Unknown | Incompatible` evaluation (requires hardware evidence for RFID, never chip model alone).
  - `sync-engine`: Consent-aware `sync_outbox`, consent revocation blocking, telemetry privacy check, customer-reviewed RFQ guard.
- **Files Changed**:
  - `Cargo.toml` (updated to 22 workspace crates)
  - `crates/rfid-core/`, `crates/cost-engine/`, `crates/inventory-engine/`, `crates/compatibility-engine/`, `crates/sync-engine/` (created)
  - `docs/FEATURES.md`, `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **42 passed, 0 failed** across 22 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **7 passed, 0 failed**.
- **Remaining Risks**:
  - Now ready to wire all new domain crates (`rfid-core`, `cost-engine`, `inventory-engine`, `compatibility-engine`, `sync-engine`) into `active5-cli` and `active5-mcp` as planned in `docs/FEATURES.md`.
- **Hardware Verification Status**: Deferred.
- **Next Recommended Task**: Expand `active5-cli` and `active5-mcp` to expose all features listed in `docs/FEATURES.md` (`encode_epc`, `decode_epc`, `calculate_unit_cost`, `compare_tco_roi`, `check_media_compatibility`, `get_reorder_alerts`, `draft_rfq_payload`, etc.).

## 2026-12-11 — Full CLI & MCP Expansion (13 MCP Tools + Extended `active5` CLI)
- **Scope**:
  - Expanded `crates/active5-mcp` from 5 to 13 tools covering ZPL/TSPL rendering, GS1 SGTIN-96 encode/decode, unit cost & TCO/ROI, media compatibility, inventory reorder alerts, and customer-reviewed RFQ drafting.
  - Expanded `crates/active5-cli` with `render`, `rfid encode-sgtin96`, `rfid decode-sgtin96`, `cost calc-label`, and `compat check`.
  - Updated `docs/FEATURES.md` and `docs/ARCHITECTURE.md`.
- **Files Changed**:
  - `crates/active5-mcp/Cargo.toml`, `crates/active5-mcp/src/lib.rs` (updated)
  - `crates/active5-cli/Cargo.toml`, `crates/active5-cli/src/lib.rs` (updated)
  - `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md` (updated)
- **Test Commands & Actual Results**:
  - `cargo test --workspace --offline`: Exit 0 — **42 passed, 0 failed** across 22 Rust crates.
  - `node --test web/test/smoke.test.mjs`: Exit 0 — **7 passed, 0 failed**.
- **Hardware Verification Status**: Deferred.
