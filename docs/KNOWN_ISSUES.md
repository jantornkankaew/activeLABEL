# Known Issues & Blockers — Active 5 Universal Auto-ID Platform

Last Updated: 2026-12-11

| ID | Severity | Area | Description | Status | Mitigation / Next Action |
|---|---|---|---|---|---|
| `KI-001` | High | Build / Source | 15 Rust workspace crates and `web/` PWA shell exist and pass unit/smoke tests; glyph rasterization, 2D barcodes (QR/DataMatrix), WASM bridge, daemon `main.rs`, and full designer object editing remain to be built. | Open | Execute `DES-002`..`DES-005`, `RAS-002`/`RAS-003`, and `PRT-004`..`PRT-006` per `docs/TASKS.md`. |
| `KI-002` | Medium | VCS | `.git` is not initialized in `/Users/jantorn/Documents/activeLabelv2`. | Resolved | Initialized Git repository and `.gitignore` in `ARC-002`. |
| `KI-003` | Medium | Tooling / WASM | `wasm-pack` is not installed on the host (`which wasm-pack` returned not found). | Open | Install `wasm-pack` or configure `wasm32-unknown-unknown` + `wasm-bindgen-cli` before `RAS-001` WASM packaging. |
| `KI-004` | High | Hardware QA | No physical Zebra/TSC (203/300/600 DPI) printers or UHF RFID readers are attached/verified. | Open | Build fault-injecting printer simulator (`PRT-002`) first; schedule physical hardware verification for `PRT-006` and Phase 4 without marking simulator passes as hardware acceptance. |
