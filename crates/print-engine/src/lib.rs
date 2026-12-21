//! Bounded local print engine with durable SQLite state transitions.
//! Never equates transport write success with physical print completion, and
//! transitions uncertain outcomes to `JobState::Unknown`.

#![forbid(unsafe_code)]

use local_database::{DbError, LocalDatabase};
use printer_abstraction::JobState;
use std::net::SocketAddr;
use thiserror::Error;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::{timeout, Duration};

#[derive(Debug, Error)]
pub enum PrintEngineError {
    #[error("database error: {0}")]
    Db(#[from] DbError),
    #[error("transport error (job transitioned to unknown if write started): {0}")]
    Transport(String),
}

#[derive(Debug, Clone, Copy)]
pub struct TcpSendOptions {
    pub chunk_bytes: usize,
    pub io_timeout: Duration,
}

impl Default for TcpSendOptions {
    fn default() -> Self {
        Self {
            chunk_bytes: 4096,
            io_timeout: Duration::from_secs(5),
        }
    }
}

/// Sends a pre-rendered payload over any `AsyncWrite` transport while persisting durable states.
/// - Assumes caller already transitioned `Pending/Queued` -> `Sending` (or transitions here).
/// - Transitions to `Submitted` (never `Confirmed`) upon clean flush.
/// - Transitions to `Unknown` on any partial write, disconnect, or timeout after write starts.
pub async fn send_payload_with_writer<W: AsyncWrite + Unpin>(
    db: &LocalDatabase,
    job_id: &str,
    writer: &mut W,
    payload: &[u8],
    opts: TcpSendOptions,
) -> Result<JobState, PrintEngineError> {
    let chunk_size = opts.chunk_bytes.max(1);
    for chunk in payload.chunks(chunk_size) {
        match timeout(opts.io_timeout, writer.write_all(chunk)).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                db.transition_job_state(job_id, JobState::Unknown, false)?;
                return Err(PrintEngineError::Transport(e.to_string()));
            }
            Err(_) => {
                db.transition_job_state(job_id, JobState::Unknown, false)?;
                return Err(PrintEngineError::Transport("write timeout".to_string()));
            }
        }
    }

    match timeout(opts.io_timeout, writer.flush()).await {
        Ok(Ok(())) => {
            db.transition_job_state(job_id, JobState::Submitted, false)?;
            Ok(JobState::Submitted)
        }
        Ok(Err(e)) => {
            db.transition_job_state(job_id, JobState::Unknown, false)?;
            Err(PrintEngineError::Transport(e.to_string()))
        }
        Err(_) => {
            db.transition_job_state(job_id, JobState::Unknown, false)?;
            Err(PrintEngineError::Transport("flush timeout".to_string()))
        }
    }
}

/// Connects to a raw TCP printer and streams the payload with durable state transitions.
pub async fn send_job_over_tcp(
    db: &LocalDatabase,
    job_id: &str,
    addr: SocketAddr,
    payload: &[u8],
    opts: TcpSendOptions,
) -> Result<JobState, PrintEngineError> {
    db.transition_job_state(job_id, JobState::Sending, false)?;

    let connect_res = timeout(opts.io_timeout, TcpStream::connect(addr)).await;
    let mut stream = match connect_res {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => {
            db.transition_job_state(job_id, JobState::Failed, false)?;
            return Err(PrintEngineError::Transport(e.to_string()));
        }
        Err(_) => {
            db.transition_job_state(job_id, JobState::Failed, false)?;
            return Err(PrintEngineError::Transport("connect timeout".to_string()));
        }
    };

    send_payload_with_writer(db, job_id, &mut stream, payload, opts).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::pin::Pin;
    use std::task::{Context, Poll};

    struct FaultyWriter {
        written: Vec<u8>,
        fail_after_bytes: Option<usize>,
    }

    impl AsyncWrite for FaultyWriter {
        fn poll_write(
            mut self: Pin<&mut Self>,
            _cx: &mut Context<'_>,
            buf: &[u8],
        ) -> Poll<std::io::Result<usize>> {
            if let Some(limit) = self.fail_after_bytes {
                if self.written.len() >= limit {
                    return Poll::Ready(Err(std::io::Error::new(
                        std::io::ErrorKind::BrokenPipe,
                        "simulated mid-stream disconnect",
                    )));
                }
            }
            self.written.extend_from_slice(buf);
            Poll::Ready(Ok(buf.len()))
        }

        fn poll_flush(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }

        fn poll_shutdown(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }
    }

    fn setup_db_with_job(job_id: &str) -> LocalDatabase {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        let conn = db.connection();
        conn.execute(
            "INSERT INTO printer_profiles (id, schema_version, name, brand, model, adapter_id, verification_status, profile_json, updated_at_utc)
             VALUES ('prof-1', '1.0', 'Sim', 'Generic', 'Sim', 'zpl', 'simulator_verified', '{}', datetime('now'))",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO printers (id, pseudonymous_id, profile_id, name, transport_uri, created_at_utc)
             VALUES ('prt-1', 'pseudo-1', 'prof-1', 'Sim1', 'tcp://127.0.0.1:9100', datetime('now'))",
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
             VALUES (?1, 'prt-1', 'tv-1', 'prof-1', 'queued', 1, datetime('now'), datetime('now'), '2026-12-11')",
            [job_id],
        ).unwrap();
        db
    }

    #[tokio::test]
    async fn clean_send_transitions_to_submitted_never_confirmed() {
        let db = setup_db_with_job("job-ok");
        db.transition_job_state("job-ok", JobState::Sending, false)
            .unwrap();
        let mut writer = FaultyWriter {
            written: Vec::new(),
            fail_after_bytes: None,
        };
        let payload = b"^XA^FO0,0^FDACTIVE5^FS^XZ\n";

        let state = send_payload_with_writer(
            &db,
            "job-ok",
            &mut writer,
            payload,
            TcpSendOptions {
                chunk_bytes: 8,
                io_timeout: Duration::from_secs(2),
            },
        )
        .await
        .unwrap();

        assert_eq!(state, JobState::Submitted);
        assert_eq!(writer.written, payload);
    }

    #[tokio::test]
    async fn mid_stream_disconnect_marks_job_unknown_and_blocks_blind_retry() {
        let db = setup_db_with_job("job-drop");
        db.transition_job_state("job-drop", JobState::Sending, false)
            .unwrap();
        let mut writer = FaultyWriter {
            written: Vec::new(),
            fail_after_bytes: Some(16),
        };
        let payload = vec![b'A'; 64];

        let err = send_payload_with_writer(
            &db,
            "job-drop",
            &mut writer,
            &payload,
            TcpSendOptions {
                chunk_bytes: 16,
                io_timeout: Duration::from_secs(1),
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(err, PrintEngineError::Transport(_)));

        let state: String = db
            .connection()
            .query_row(
                "SELECT state FROM print_jobs WHERE id = 'job-drop'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(state, "unknown");

        let retry_err = db
            .transition_job_state("job-drop", JobState::Sending, false)
            .unwrap_err();
        assert!(matches!(
            retry_err,
            DbError::UnknownStateRequiresReconciliation(_)
        ));
    }
}
