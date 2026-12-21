//! Local SQLite storage, reversible migrations, durable print job state,
//! and idempotent usage event ledger.

#![forbid(unsafe_code)]

use printer_abstraction::JobState;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use thiserror::Error;

const MIGRATION_0001_UP: &str = include_str!("../../../migrations/0001_initial_up.sql");
const MIGRATION_0001_DOWN: &str = include_str!("../../../migrations/0001_initial_down.sql");

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("job {0} is in unknown state and requires explicit reconciliation before retry")]
    UnknownStateRequiresReconciliation(String),
    #[error("job not found: {0}")]
    JobNotFound(String),
}

pub struct LocalDatabase {
    conn: Connection,
}

impl LocalDatabase {
    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        Ok(Self { conn })
    }

    pub fn open_path(path: impl AsRef<Path>) -> Result<Self, DbError> {
        let conn = Connection::open(path)?;
        Ok(Self { conn })
    }

    pub fn apply_migrations(&self) -> Result<(), DbError> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at_utc TEXT NOT NULL
            );",
        )?;

        let applied: Option<i64> = self
            .conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = 1",
                [],
                |row| row.get(0),
            )
            .optional()?;

        if applied.is_none() {
            self.conn.execute_batch(MIGRATION_0001_UP)?;
            self.conn.execute(
                "INSERT INTO schema_migrations (version, applied_at_utc) VALUES (1, datetime('now'))",
                [],
            )?;
        }
        Ok(())
    }

    pub fn rollback_v1_migration(&self) -> Result<(), DbError> {
        self.conn.execute_batch(MIGRATION_0001_DOWN)?;
        self.conn
            .execute("DELETE FROM schema_migrations WHERE version = 1", [])?;
        Ok(())
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    /// Transitions a print job state, blocking blind retries from `Unknown` unless
    /// `explicit_reconciliation` is true.
    pub fn transition_job_state(
        &self,
        job_id: &str,
        next_state: JobState,
        explicit_reconciliation: bool,
    ) -> Result<(), DbError> {
        let current_str: Option<String> = self
            .conn
            .query_row(
                "SELECT state FROM print_jobs WHERE id = ?1",
                params![job_id],
                |row| row.get(0),
            )
            .optional()?;

        let current_str = current_str.ok_or_else(|| DbError::JobNotFound(job_id.to_string()))?;
        if current_str == "unknown" && !explicit_reconciliation {
            return Err(DbError::UnknownStateRequiresReconciliation(
                job_id.to_string(),
            ));
        }

        let next_str = job_state_str(next_state);
        self.conn.execute(
            "UPDATE print_jobs SET state = ?1, updated_at_utc = datetime('now') WHERE id = ?2",
            params![next_str, job_id],
        )?;
        Ok(())
    }

    /// Records a print event idempotently using `event_id` as primary key.
    /// Returns `true` if inserted, `false` if already present (duplicate ignored).
    pub fn record_print_event_idempotent(
        &self,
        event_id: &str,
        printer_id: &str,
        job_id: Option<&str>,
        event_type: &str,
        confirmed_qty: Option<i64>,
        unknown_qty: Option<i64>,
        reporting_date: &str,
    ) -> Result<bool, DbError> {
        let rows = self.conn.execute(
            "INSERT OR IGNORE INTO print_events (
                event_id, schema_version, job_id, printer_id, event_type,
                confirmed_qty, unknown_qty, source_confidence, created_at_utc, reporting_date
            ) VALUES (?1, '1.0', ?2, ?3, ?4, ?5, ?6, 'observed', datetime('now'), ?7)",
            params![
                event_id,
                job_id,
                printer_id,
                event_type,
                confirmed_qty,
                unknown_qty,
                reporting_date
            ],
        )?;
        Ok(rows > 0)
    }

    /// Cancels a non-terminal job, returning an error if already terminal or unknown.
    pub fn cancel_job(&self, job_id: &str) -> Result<(), DbError> {
        self.transition_job_state(job_id, JobState::Cancelled, false)
    }

    /// Explicitly reconciles a job in `Unknown` state to a resolved terminal state
    /// (`Confirmed` or `Failed`) and logs an idempotent reconciliation event.
    pub fn reconcile_unknown_job(
        &self,
        job_id: &str,
        resolved_state: JobState,
        event_id: &str,
        reporting_date: &str,
    ) -> Result<(), DbError> {
        let printer_id: String = self
            .conn
            .query_row(
                "SELECT printer_id FROM print_jobs WHERE id = ?1",
                params![job_id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| DbError::JobNotFound(job_id.to_string()))?;

        self.transition_job_state(job_id, resolved_state, true)?;
        let confirmed = if resolved_state == JobState::Confirmed {
            Some(1)
        } else {
            None
        };
        self.record_print_event_idempotent(
            event_id,
            &printer_id,
            Some(job_id),
            "reconciled",
            confirmed,
            None,
            reporting_date,
        )?;
        Ok(())
    }

    /// Creates a reprint job referencing `original_job_id` and records a reprint event
    /// so physical reprint attempts remain distinct from original logical labels.
    pub fn create_reprint_job(
        &self,
        original_job_id: &str,
        new_job_id: &str,
        event_id: &str,
        reporting_date: &str,
    ) -> Result<(), DbError> {
        let (printer_id, template_version_id, profile_id, requested_qty): (String, String, String, i64) = self
            .conn
            .query_row(
                "SELECT printer_id, template_version_id, profile_id, requested_qty FROM print_jobs WHERE id = ?1",
                params![original_job_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?
            .ok_or_else(|| DbError::JobNotFound(original_job_id.to_string()))?;

        self.conn.execute(
            "INSERT INTO print_jobs (id, printer_id, template_version_id, profile_id, state, requested_qty, created_at_utc, updated_at_utc, reporting_date)
             VALUES (?1, ?2, ?3, ?4, 'pending', ?5, datetime('now'), datetime('now'), ?6)",
            params![new_job_id, printer_id, template_version_id, profile_id, requested_qty, reporting_date],
        )?;

        self.conn.execute(
            "INSERT OR IGNORE INTO print_events (
                event_id, schema_version, job_id, printer_id, event_type,
                requested_qty, reprints, source_confidence, created_at_utc, reporting_date
            ) VALUES (?1, '1.0', ?2, ?3, 'reprint_created', ?4, ?4, 'observed', datetime('now'), ?5)",
            params![event_id, new_job_id, printer_id, requested_qty, reporting_date],
        )?;

        Ok(())
    }
}

fn job_state_str(state: JobState) -> &'static str {
    match state {
        JobState::Pending => "pending",
        JobState::Rendered => "rendered",
        JobState::Queued => "queued",
        JobState::Sending => "sending",
        JobState::Submitted => "submitted",
        JobState::Confirmed => "confirmed",
        JobState::Unknown => "unknown",
        JobState::Failed => "failed",
        JobState::Cancelled => "cancelled",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_printer_and_job(db: &LocalDatabase) {
        let conn = db.connection();
        conn.execute(
            "INSERT INTO printer_profiles (id, schema_version, name, brand, model, adapter_id, verification_status, profile_json, updated_at_utc)
             VALUES ('prof-1', '1.0', 'Sim', 'Generic', 'Sim', 'zpl', 'untested', '{}', datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO printers (id, pseudonymous_id, profile_id, name, transport_uri, created_at_utc)
             VALUES ('prt-1', 'pseudo-1', 'prof-1', 'Line 1', 'tcp://127.0.0.1:9100', datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO label_templates (id, name, created_at_utc, updated_at_utc)
             VALUES ('tpl-1', 'Shipping', datetime('now'), datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO template_versions (id, template_id, schema_version, version_number, document_json, created_at_utc)
             VALUES ('tv-1', 'tpl-1', '1.0', 1, '{}', datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO print_jobs (id, printer_id, template_version_id, profile_id, state, requested_qty, created_at_utc, updated_at_utc, reporting_date)
             VALUES ('job-1', 'prt-1', 'tv-1', 'prof-1', 'pending', 10, datetime('now'), datetime('now'), '2026-12-11')",
            [],
        ).unwrap();
    }

    #[test]
    fn migrations_apply_and_rollback_cleanly() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        // Idempotent second apply
        db.apply_migrations().unwrap();

        let count: i64 = db
            .connection()
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='print_jobs'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);

        db.rollback_v1_migration().unwrap();
        let count_after: i64 = db
            .connection()
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='print_jobs'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count_after, 0);

        // Re-apply after rollback
        db.apply_migrations().unwrap();
    }

    #[test]
    fn unknown_state_blocks_blind_retry_and_events_are_idempotent() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        seed_printer_and_job(&db);

        db.transition_job_state("job-1", JobState::Unknown, false)
            .unwrap();
        let err = db
            .transition_job_state("job-1", JobState::Pending, false)
            .unwrap_err();
        assert!(matches!(
            err,
            DbError::UnknownStateRequiresReconciliation(_)
        ));

        db.transition_job_state("job-1", JobState::Confirmed, true)
            .unwrap();

        assert!(db
            .record_print_event_idempotent(
                "evt-1",
                "prt-1",
                Some("job-1"),
                "confirmed",
                Some(10),
                None,
                "2026-12-11",
            )
            .unwrap());
        assert!(!db
            .record_print_event_idempotent(
                "evt-1",
                "prt-1",
                Some("job-1"),
                "confirmed",
                Some(10),
                None,
                "2026-12-11",
            )
            .unwrap());
    }

    #[test]
    fn reconcile_and_reprint_maintain_audit_trail() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        seed_printer_and_job(&db);

        db.transition_job_state("job-1", JobState::Unknown, false)
            .unwrap();
        db.reconcile_unknown_job("job-1", JobState::Failed, "evt-rec-1", "2026-12-11")
            .unwrap();

        db.create_reprint_job("job-1", "job-2", "evt-rep-1", "2026-12-11")
            .unwrap();
        let reprints: i64 = db
            .connection()
            .query_row(
                "SELECT reprints FROM print_events WHERE event_id = 'evt-rep-1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(reprints, 10);

        db.cancel_job("job-2").unwrap();
        let state: String = db
            .connection()
            .query_row("SELECT state FROM print_jobs WHERE id = 'job-2'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(state, "cancelled");
    }
}
