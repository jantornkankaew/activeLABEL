# Codex repository instructions — Active 5 Universal Auto-ID Platform

Read `MASTER_PLAN.md` before planning or changing implementation. The plan is a proposed baseline, not proof of existing features. Preserve the existing repository and working code.

## First assignment
1. Inspect repository structure, manifests, existing architecture, git status, database schemas, tests and documentation. Do not expose credentials or customer data.
2. Run existing safe baseline tests where possible; report actual commands/results and blockers.
3. Map existing features against MASTER_PLAN.md: complete (with evidence), partial, missing, defective, or unverified.
4. Produce a dependency-aware 90-day backlog with task IDs, affected files, acceptance criteria, hardware dependencies and estimated effort ranges. Identify what can be reused. Do not start a full rewrite.
5. Record findings in `docs/GAP_ANALYSIS.md`, `docs/TASKS.md`, `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md` (adapt to existing documentation layout). Recommend the first bounded P0 implementation task.

## Implementation rules
- Work one bounded task at a time; preserve existing behavior and user changes. Avoid unrelated refactors, framework replacements and destructive operations. Obtain approval for major architecture changes.
- Follow universal 1-bit raster, shared preview/output, physical units and integer barcode module requirements. No resident font dependency.
- Keep local printing independent of cloud, bounded in memory and recoverable. Never infer physical completion from successful writes or timing. Never blindly retry unknown outcomes.
- Protect RFID identity consistency and distinguish encode from print verification. No irreversible RFID operations without authorization.
- Collect local usage events from the beginning; no unsolicited cloud telemetry. Follow data minimization and permission rules in MASTER_PLAN.md.
- Use real capability evidence for printer adapters; mark untested devices and unknown capabilities. No invented tests or performance claims.
- Add appropriate tests, run regressions, document limitations, update task/progress records. Keep schema migrations compatible and reversible where feasible.
- Do not mark hardware acceptance complete based solely on simulator results.
- Follow `docs/UI_STANDARDS.md` for all UI additions and changes: use the Active 5 Blue (`#008CD2`) + Leaf Green (`#6EB43F`) theme, global button & textbox systems (`styles.css`), `NumberField` (`−`/`+` stepper with direct typing, no native spinners), segmented/pill tab standard, custom `SelectField` (`role="listbox"`, no native `<select>`), and shared millimeter SVG rendering (`LabelSvgRenderer`).

## Required reporting per task
Task ID; scope; files changed; decisions and assumptions; test commands and actual results; remaining risks; hardware verification status; next recommended task.

## Documentation
Maintain architecture, requirements, data model, API spec, task backlog, progress, test plan, privacy, changelog and known issues in the repository's established documentation structure. Avoid duplicating existing documents unnecessarily.
