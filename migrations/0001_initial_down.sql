-- Active 5 Local SQLite Schema v1.0 (Down / Rollback)

PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS sync_outbox;
DROP TABLE IF EXISTS consent_records;
DROP TABLE IF EXISTS daily_usage;
DROP TABLE IF EXISTS rfid_encode_events;
DROP TABLE IF EXISTS rfid_serial_registry;
DROP TABLE IF EXISTS print_events;
DROP TABLE IF EXISTS print_job_items;
DROP TABLE IF EXISTS print_jobs;
DROP TABLE IF EXISTS template_versions;
DROP TABLE IF EXISTS label_templates;
DROP TABLE IF EXISTS printer_calibrations;
DROP TABLE IF EXISTS printer_capabilities;
DROP TABLE IF EXISTS printers;
DROP TABLE IF EXISTS printer_profiles;
DROP TABLE IF EXISTS departments;
DROP TABLE IF EXISTS sites;
DROP TABLE IF EXISTS organizations;

PRAGMA foreign_keys = ON;
