//! Consent-aware local outbox and customer-reviewed RFQ payload builder.
//! Revoking consent immediately blocks queued future telemetry sends.

#![forbid(unsafe_code)]

use local_api::{validate_telemetry_payload, SecurityError};
use local_database::LocalDatabase;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("privacy validation failed: {0}")]
    Privacy(#[from] SecurityError),
    #[error("telemetry consent not granted")]
    ConsentNotGranted,
    #[error("RFQ must be explicitly reviewed by the customer before queuing")]
    RfqNotReviewed,
}

pub fn set_consent(db: &LocalDatabase, purpose: &str, granted: bool) -> Result<(), SyncError> {
    db.connection().execute(
        "INSERT INTO consent_records (id, purpose, granted, updated_at_utc)
         VALUES (?1, ?1, ?2, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET granted = excluded.granted, updated_at_utc = datetime('now')",
        params![purpose, i32::from(granted)],
    )?;
    if !granted && purpose == "aggregate_telemetry" {
        db.connection().execute(
            "UPDATE sync_outbox SET status = 'blocked_by_consent' WHERE status = 'pending' AND event_type = 'aggregate_telemetry'",
            [],
        )?;
    }
    Ok(())
}

pub fn has_consent(db: &LocalDatabase, purpose: &str) -> Result<bool, SyncError> {
    let val: Option<i64> = db
        .connection()
        .query_row(
            "SELECT granted FROM consent_records WHERE purpose = ?1",
            params![purpose],
            |r| r.get(0),
        )
        .optional()?;
    Ok(val == Some(1))
}

/// Queues an aggregate telemetry payload only if consent is granted and privacy allowlist passes.
pub fn enqueue_telemetry(
    db: &LocalDatabase,
    outbox_id: &str,
    payload: &Value,
) -> Result<(), SyncError> {
    if !has_consent(db, "aggregate_telemetry")? {
        return Err(SyncError::ConsentNotGranted);
    }
    validate_telemetry_payload(payload)?;
    db.connection().execute(
        "INSERT OR IGNORE INTO sync_outbox (id, event_type, payload_json, status, created_at_utc)
         VALUES (?1, 'aggregate_telemetry', ?2, 'pending', datetime('now'))",
        params![outbox_id, payload.to_string()],
    )?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RfqDraft {
    pub sku: String,
    pub quantity: u64,
    pub recipient_supplier_id: String,
    pub customer_reviewed: bool,
}

/// Queues a customer-reviewed RFQ into `sync_outbox`. Unreviewed RFQs are rejected.
pub fn enqueue_reviewed_rfq(
    db: &LocalDatabase,
    outbox_id: &str,
    draft: &RfqDraft,
) -> Result<(), SyncError> {
    if !draft.customer_reviewed {
        return Err(SyncError::RfqNotReviewed);
    }
    let json = serde_json::to_string(draft).unwrap_or_default();
    db.connection().execute(
        "INSERT OR IGNORE INTO sync_outbox (id, event_type, payload_json, status, created_at_utc)
         VALUES (?1, 'rfq_submit', ?2, 'pending', datetime('now'))",
        params![outbox_id, json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn revoking_consent_blocks_pending_telemetry_and_rfq_requires_review() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();

        let safe = json!({ "event_id": "e1", "confirmed_qty": 50 });
        assert!(matches!(
            enqueue_telemetry(&db, "ob-1", &safe),
            Err(SyncError::ConsentNotGranted)
        ));

        set_consent(&db, "aggregate_telemetry", true).unwrap();
        enqueue_telemetry(&db, "ob-1", &safe).unwrap();

        set_consent(&db, "aggregate_telemetry", false).unwrap();
        let status: String = db
            .connection()
            .query_row("SELECT status FROM sync_outbox WHERE id = 'ob-1'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(status, "blocked_by_consent");

        let unreviewed = RfqDraft {
            sku: "LBL-100x50".to_string(),
            quantity: 10_000,
            recipient_supplier_id: "sup-1".to_string(),
            customer_reviewed: false,
        };
        assert!(matches!(
            enqueue_reviewed_rfq(&db, "rfq-1", &unreviewed),
            Err(SyncError::RfqNotReviewed)
        ));
    }
}
