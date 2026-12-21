-- Active 5 Local SQLite Schema v1.0 (Up)
-- Matches MASTER_PLAN.md §5 logical tables with idempotent event IDs,
-- UTC timestamps + local reporting dates, and durable job states.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sites (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id),
    name TEXT NOT NULL,
    timezone TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    site_id TEXT NOT NULL REFERENCES sites(id),
    name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS printer_profiles (
    id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL,
    name TEXT NOT NULL,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    adapter_id TEXT NOT NULL,
    verification_status TEXT NOT NULL,
    profile_json TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS printers (
    id TEXT PRIMARY KEY,
    pseudonymous_id TEXT NOT NULL UNIQUE,
    site_id TEXT REFERENCES sites(id),
    department_id TEXT REFERENCES departments(id),
    profile_id TEXT NOT NULL REFERENCES printer_profiles(id),
    name TEXT NOT NULL,
    transport_uri TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS printer_capabilities (
    printer_id TEXT PRIMARY KEY REFERENCES printers(id) ON DELETE CASCADE,
    feedback_level TEXT NOT NULL,
    capabilities_json TEXT NOT NULL,
    verified_at_utc TEXT
);

CREATE TABLE IF NOT EXISTS printer_calibrations (
    id TEXT PRIMARY KEY,
    printer_id TEXT NOT NULL REFERENCES printers(id) ON DELETE CASCADE,
    dots_per_mm_x REAL NOT NULL,
    dots_per_mm_y REAL NOT NULL,
    calibrated_speed_ips REAL NOT NULL,
    measured_pitch_mm REAL NOT NULL,
    calibrated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS label_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS template_versions (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL REFERENCES label_templates(id) ON DELETE CASCADE,
    schema_version TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    document_json TEXT NOT NULL,
    created_at_utc TEXT NOT NULL,
    UNIQUE(template_id, version_number)
);

CREATE TABLE IF NOT EXISTS print_jobs (
    id TEXT PRIMARY KEY,
    printer_id TEXT NOT NULL REFERENCES printers(id),
    template_version_id TEXT NOT NULL REFERENCES template_versions(id),
    profile_id TEXT NOT NULL REFERENCES printer_profiles(id),
    state TEXT NOT NULL CHECK (
        state IN (
            'pending', 'rendered', 'queued', 'sending',
            'submitted', 'confirmed', 'unknown', 'failed', 'cancelled'
        )
    ),
    requested_qty INTEGER NOT NULL CHECK (requested_qty >= 0),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL,
    reporting_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS print_job_items (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES print_jobs(id) ON DELETE CASCADE,
    sequence_no INTEGER NOT NULL,
    attempt_no INTEGER NOT NULL DEFAULT 1,
    reprint_of_item_id TEXT REFERENCES print_job_items(id),
    state TEXT NOT NULL CHECK (
        state IN (
            'pending', 'rendered', 'queued', 'sending',
            'submitted', 'confirmed', 'unknown', 'failed', 'cancelled'
        )
    ),
    payload_hash TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS print_events (
    event_id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL,
    job_id TEXT REFERENCES print_jobs(id),
    printer_id TEXT NOT NULL REFERENCES printers(id),
    event_type TEXT NOT NULL,
    requested_qty INTEGER,
    submitted_qty INTEGER,
    estimated_qty INTEGER,
    confirmed_qty INTEGER,
    unknown_qty INTEGER,
    reprints INTEGER NOT NULL DEFAULT 0,
    estimated_media_meters REAL,
    error_count INTEGER NOT NULL DEFAULT 0,
    source_confidence TEXT NOT NULL,
    created_at_utc TEXT NOT NULL,
    reporting_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rfid_serial_registry (
    id TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    epc_hex TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('allocated', 'encoded', 'verified', 'voided')),
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rfid_encode_events (
    event_id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES print_jobs(id),
    printer_id TEXT NOT NULL REFERENCES printers(id),
    epc_hex TEXT NOT NULL,
    encode_status TEXT NOT NULL CHECK (encode_status IN ('good', 'bad', 'unknown')),
    print_status TEXT NOT NULL CHECK (print_status IN ('pending', 'confirmed', 'unknown', 'failed')),
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_usage (
    reporting_date TEXT NOT NULL,
    printer_id TEXT NOT NULL REFERENCES printers(id),
    requested_qty INTEGER,
    submitted_qty INTEGER,
    estimated_qty INTEGER,
    confirmed_qty INTEGER,
    unknown_qty INTEGER,
    reprints INTEGER NOT NULL DEFAULT 0,
    estimated_media_meters REAL,
    error_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (reporting_date, printer_id)
);

CREATE TABLE IF NOT EXISTS consent_records (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL CHECK (purpose IN ('aggregate_telemetry', 'direct_marketing')),
    granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_outbox (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'blocked_by_consent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at_utc TEXT NOT NULL
);
