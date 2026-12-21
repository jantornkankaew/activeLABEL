# Privacy & Local-First Data Policy — Active 5

Last Updated: 2026-12-11

## 1. Local-Only Data (Never Sent in Telemetry)
Per `MASTER_PLAN.md` §7, the following remain strictly on the customer's local device:
- Label templates and layout definitions
- Text, barcode payloads, serial numbers, EPC, and TID values
- Raw images and packed 1-bit rasters
- Production records, credentials, internal printer IPs, and private cost data

## 2. Optional Telemetry & Marketing Permissions
- Local design, rendering, printing, analytics, cost, and stock features operate 100% offline with zero telemetry.
- Aggregate usage sharing (`aggregate_telemetry`) and direct marketing (`direct_marketing`) require separate, explicit opt-in consent (`consent_records` table).
- Revoking consent immediately blocks queued future sends in `sync_outbox`.

## 3. Local API Security Boundary
- Binds to loopback (`127.0.0.1`) by default (`crates/local-api`).
- Requires bearer token authentication (minimum 16 bytes, constant-time verification).
- Enforces `Host` header allowlist (DNS rebinding protection) and `Origin` header validation (CSRF protection).
- Remote LAN mode requires explicit opt-in configuration.
