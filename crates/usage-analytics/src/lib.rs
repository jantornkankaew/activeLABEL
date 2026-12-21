//! Offline local usage aggregation and CSV export.
//! Preserves NULL for unavailable quantities (never defaults NULL to 0)
//! and keeps requested, submitted, estimated, confirmed, and unknown separate.

#![forbid(unsafe_code)]

use local_database::LocalDatabase;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fmt::Write as _;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AnalyticsError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DailyUsageSummary {
    pub reporting_date: String,
    pub printer_id: String,
    pub requested_qty: Option<i64>,
    pub submitted_qty: Option<i64>,
    pub estimated_qty: Option<i64>,
    pub confirmed_qty: Option<i64>,
    pub unknown_qty: Option<i64>,
    pub reprints: i64,
    pub error_count: i64,
}

/// Recomputes and stores `daily_usage` for `(reporting_date, printer_id)` from `print_events`.
pub fn aggregate_daily_usage(
    db: &LocalDatabase,
    reporting_date: &str,
    printer_id: &str,
) -> Result<DailyUsageSummary, AnalyticsError> {
    let conn = db.connection();
    let summary = conn.query_row(
        "SELECT
            SUM(requested_qty),
            SUM(submitted_qty),
            SUM(estimated_qty),
            SUM(confirmed_qty),
            SUM(unknown_qty),
            COALESCE(SUM(reprints), 0),
            COALESCE(SUM(error_count), 0)
         FROM print_events
         WHERE reporting_date = ?1 AND printer_id = ?2",
        params![reporting_date, printer_id],
        |row| {
            Ok(DailyUsageSummary {
                reporting_date: reporting_date.to_string(),
                printer_id: printer_id.to_string(),
                requested_qty: row.get(0)?,
                submitted_qty: row.get(1)?,
                estimated_qty: row.get(2)?,
                confirmed_qty: row.get(3)?,
                unknown_qty: row.get(4)?,
                reprints: row.get(5)?,
                error_count: row.get(6)?,
            })
        },
    )?;

    conn.execute(
        "INSERT INTO daily_usage (
            reporting_date, printer_id, requested_qty, submitted_qty,
            estimated_qty, confirmed_qty, unknown_qty, reprints, error_count
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(reporting_date, printer_id) DO UPDATE SET
            requested_qty = excluded.requested_qty,
            submitted_qty = excluded.submitted_qty,
            estimated_qty = excluded.estimated_qty,
            confirmed_qty = excluded.confirmed_qty,
            unknown_qty = excluded.unknown_qty,
            reprints = excluded.reprints,
            error_count = excluded.error_count",
        params![
            summary.reporting_date,
            summary.printer_id,
            summary.requested_qty,
            summary.submitted_qty,
            summary.estimated_qty,
            summary.confirmed_qty,
            summary.unknown_qty,
            summary.reprints,
            summary.error_count,
        ],
    )?;

    Ok(summary)
}

/// Exports `daily_usage` rows to an offline CSV string. Unavailable values remain empty.
pub fn export_daily_usage_csv(db: &LocalDatabase) -> Result<String, AnalyticsError> {
    let conn = db.connection();
    let mut stmt = conn.prepare(
        "SELECT reporting_date, printer_id, requested_qty, submitted_qty,
                estimated_qty, confirmed_qty, unknown_qty, reprints, error_count
         FROM daily_usage
         ORDER BY reporting_date ASC, printer_id ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(DailyUsageSummary {
            reporting_date: row.get(0)?,
            printer_id: row.get(1)?,
            requested_qty: row.get(2)?,
            submitted_qty: row.get(3)?,
            estimated_qty: row.get(4)?,
            confirmed_qty: row.get(5)?,
            unknown_qty: row.get(6)?,
            reprints: row.get(7)?,
            error_count: row.get(8)?,
        })
    })?;

    let mut out = String::from(
        "reporting_date,printer_id,requested_qty,submitted_qty,estimated_qty,confirmed_qty,unknown_qty,reprints,error_count\n",
    );
    for row in rows {
        let r = row?;
        let fmt_opt = |v: Option<i64>| v.map(|n| n.to_string()).unwrap_or_default();
        let _ = writeln!(
            out,
            "{},{},{},{},{},{},{},{},{}",
            r.reporting_date,
            r.printer_id,
            fmt_opt(r.requested_qty),
            fmt_opt(r.submitted_qty),
            fmt_opt(r.estimated_qty),
            fmt_opt(r.confirmed_qty),
            fmt_opt(r.unknown_qty),
            r.reprints,
            r.error_count
        );
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregates_events_without_turning_null_into_zero_and_exports_csv() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        let conn = db.connection();
        conn.execute(
            "INSERT INTO printer_profiles (id, schema_version, name, brand, model, adapter_id, verification_status, profile_json, updated_at_utc)
             VALUES ('prof-1', '1.0', 'Sim', 'Generic', 'Sim', 'zpl', 'untested', '{}', datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO printers (id, pseudonymous_id, profile_id, name, transport_uri, created_at_utc)
             VALUES ('prt-1', 'pseudo-1', 'prof-1', 'Sim1', 'tcp://127.0.0.1:9100', datetime('now'))",
            [],
        ).unwrap();

        db.record_print_event_idempotent(
            "evt-1",
            "prt-1",
            None,
            "confirmed",
            Some(25),
            None,
            "2026-12-11",
        )
        .unwrap();
        db.record_print_event_idempotent(
            "evt-2",
            "prt-1",
            None,
            "unknown",
            None,
            Some(3),
            "2026-12-11",
        )
        .unwrap();

        let summary = aggregate_daily_usage(&db, "2026-12-11", "prt-1").unwrap();
        assert_eq!(summary.confirmed_qty, Some(25));
        assert_eq!(summary.unknown_qty, Some(3));
        assert_eq!(summary.requested_qty, None);

        let csv = export_daily_usage_csv(&db).unwrap();
        assert!(csv.contains("2026-12-11,prt-1,,,,25,3,0,0"));
    }
}
