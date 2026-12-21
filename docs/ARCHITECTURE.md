# Architecture — Active 5 Universal Auto-ID Platform

Last Updated: 2026-12-11

## 1. Workspace Structure (17 Rust Crates + Offline PWA)

```text
Web UI / PWA (`web/`)
  ├─ Offline service worker (`sw.js`), mm/DPI designer (`src/designer.js`)
  └─ Authenticated Loopback HTTP (`127.0.0.1:47555`)
        │
AI Agents / Scripts
  ├─ CLI (`active5` -> `crates/active5-cli`)
  └─ MCP JSON-RPC 2.0 stdio (`active5 mcp` -> `crates/active5-mcp`)
        │
Rust Core & Local Service
  ├─ `shared-models`        : `Mm`, `Dots`, `DpiProfile` (actual X/Y dots/mm), `SchemaVersion`
  ├─ `label-document`       : Printer-independent versioned document model
  ├─ `font-engine`          : Portable font registry & Thai cluster segmentation
  ├─ `raster-engine`        : Canonical packed 1-bit raster, dithering, DPI comparison, safe cropping
  ├─ `barcode-engine`       : Integer-dot 1D/2D modules + quiet-zone validation
  ├─ `quality-analyzer`     : Thin line, small text, sub-dot barcode, clipping diagnostics
  ├─ `printer-abstraction`  : Capability flags (`FeedbackLevel` L0–L3), `PrinterProfile`, `JobState`
  ├─ `printer-adapters`     : ZPL (`^GFA`) & TSPL (`BITMAP`) adapters, consecutive copy batching
  ├─ `flow-controller`      : Per-printer L0–L3 pacing & dual label/byte limits
  ├─ `print-engine`         : Durable `Sending -> Submitted / Unknown` state machine
  ├─ `printer-simulator`    : Fault-injecting TCP simulator (small buffers, slow drain, disconnect)
  ├─ `local-database`       : SQLite migrations (`migrations/`), job/reprint/event ledger
  ├─ `usage-analytics`      : Offline `daily_usage` aggregation (`NULL` preserved) & CSV export
  ├─ `local-api`            : Loopback, bearer auth, Host/Origin DNS-rebinding/CSRF, telemetry allowlist
  └─ `local-service`        : Axum HTTP daemon (`src/main.rs`)
```

## 2. AI Control Surfaces (CLI + MCP)
- **CLI**: `cargo run -p active5-cli -- --help`
- **MCP Server (stdio)**: `cargo run -p active5-cli -- mcp`
  - 13 Tools: `validate_label_document`, `simulate_dpi_comparison`, `render_zpl_or_tspl`, `export_usage_csv`, `cancel_print_job`, `reconcile_unknown_job`, `encode_sgtin96`, `decode_sgtin96`, `calculate_unit_cost`, `compare_tco_roi`, `check_media_compatibility`, `get_reorder_alerts`, `draft_rfq_payload`.
  - Enforces all safety invariants: never blindly retries `unknown` jobs, never sends local-only label payloads in telemetry, and operates 100% offline.
- **Full Feature & AI Coverage Roadmap**: See [FEATURES.md](docs/FEATURES.md) for the complete Phase 0–10 feature list and planned CLI/MCP mappings.
