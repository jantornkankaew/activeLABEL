//! Authenticated offline-first local HTTP service (Axum).
//! Enforces loopback/token/Host/Origin security and never blocks printing on cloud.

#![forbid(unsafe_code)]

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use compatibility_engine::{
    evaluate_supply_compatibility, CompatibilityReport, PrinterMediaEnvelope, SupplySpec,
};
use cost_engine::cost_per_good_item;
use label_document::LabelDocument;
use local_api::{LocalApiSecurityConfig, SecurityError};
use local_database::LocalDatabase;
use printer_abstraction::JobState;
use quality_analyzer::{analyze_document, QualityIssue};
use rfid_core::Sgtin96;
use serde::{Deserialize, Serialize};
use shared_models::DpiProfile;
use std::sync::{Arc, Mutex};
use usage_analytics::export_daily_usage_csv;

#[derive(Clone)]
pub struct AppState {
    pub security: Arc<LocalApiSecurityConfig>,
    pub db: Arc<Mutex<LocalDatabase>>,
}

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub offline_ready: bool,
}

#[derive(Debug, Deserialize)]
pub struct ValidateDocRequest {
    pub document: LabelDocument,
    pub dpi: u16,
}

#[derive(Debug, Serialize)]
pub struct ValidateDocResponse {
    pub valid: bool,
    pub issues: Vec<QualityIssue>,
}

fn authorize(headers: &HeaderMap, security: &LocalApiSecurityConfig) -> Result<(), StatusCode> {
    let bearer = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "));
    let host = headers.get("host").and_then(|v| v.to_str().ok());
    let origin = headers.get("origin").and_then(|v| v.to_str().ok());

    security
        .verify_request(bearer, host, origin)
        .map_err(|e| match e {
            SecurityError::Unauthorized => StatusCode::UNAUTHORIZED,
            _ => StatusCode::FORBIDDEN,
        })
}

async fn health(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<HealthResponse>, StatusCode> {
    authorize(&headers, &state.security)?;
    Ok(Json(HealthResponse {
        status: "ok",
        offline_ready: true,
    }))
}

async fn validate_document_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ValidateDocRequest>,
) -> Result<Json<ValidateDocResponse>, StatusCode> {
    authorize(&headers, &state.security)?;
    let dpi = DpiProfile::from_nominal_dpi(req.dpi).ok_or(StatusCode::BAD_REQUEST)?;
    let valid = req.document.validate().is_ok();
    let issues = analyze_document(&req.document, dpi);
    Ok(Json(ValidateDocResponse { valid, issues }))
}

async fn export_analytics_csv_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<String, StatusCode> {
    authorize(&headers, &state.security)?;
    let db = state
        .db
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    export_daily_usage_csv(&db).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

#[derive(Debug, Deserialize)]
pub struct ReconcileRequest {
    pub resolved_state: JobState,
    pub event_id: String,
    pub reporting_date: String,
}

async fn cancel_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    authorize(&headers, &state.security)?;
    let db = state
        .db
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    db.cancel_job(&job_id)
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(|_| StatusCode::CONFLICT)
}

async fn reconcile_job_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
    Json(req): Json<ReconcileRequest>,
) -> Result<StatusCode, StatusCode> {
    authorize(&headers, &state.security)?;
    let db = state
        .db
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    db.reconcile_unknown_job(&job_id, req.resolved_state, &req.event_id, &req.reporting_date)
        .map(|_| StatusCode::OK)
        .map_err(|_| StatusCode::CONFLICT)
}

#[derive(Debug, Deserialize)]
pub struct UnitCostRequest {
    pub variable_cost_per_attempt: f64,
    pub yield_rate: f64,
}

#[derive(Debug, Serialize)]
pub struct UnitCostResponse {
    pub expected_cost_per_good_item: f64,
}

async fn encode_sgtin96_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<Sgtin96>,
) -> Result<Json<serde_json::Value>, StatusCode> {
    authorize(&headers, &state.security)?;
    let hex = req.encode_hex().map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(serde_json::json!({ "epc_hex": hex })))
}

async fn unit_cost_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UnitCostRequest>,
) -> Result<Json<UnitCostResponse>, StatusCode> {
    authorize(&headers, &state.security)?;
    let cost = cost_per_good_item(req.variable_cost_per_attempt, req.yield_rate)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(UnitCostResponse {
        expected_cost_per_good_item: cost,
    }))
}

#[derive(Debug, Serialize, PartialEq, Eq, Clone)]
pub struct OsPrinterInfo {
    pub name: String,
    pub status: String,
    pub is_default: bool,
}

/// Parse `lpstat -p -d` output into structured OS printer entries.
pub fn parse_lpstat_output(output: &str) -> Vec<OsPrinterInfo> {
    let mut default_name: Option<String> = None;
    let mut printers: Vec<(String, String)> = Vec::new();

    for raw_line in output.lines() {
        let line = raw_line.trim();
        if let Some(rest) = line.strip_prefix("system default destination:") {
            let name = rest.trim();
            if !name.is_empty() {
                default_name = Some(name.to_string());
            }
            continue;
        }
        if let Some(rest) = line.strip_prefix("printer ") {
            let mut parts = rest.splitn(2, char::is_whitespace);
            let name = parts.next().unwrap_or("").trim();
            if name.is_empty() {
                continue;
            }
            let detail = parts.next().unwrap_or("").to_lowercase();
            let status = if detail.contains("now printing") {
                "printing"
            } else if detail.contains("disabled") {
                "disabled"
            } else if detail.contains("idle") {
                "idle"
            } else {
                "ready"
            };
            printers.push((name.to_string(), status.to_string()));
        }
    }

    printers
        .into_iter()
        .map(|(name, status)| OsPrinterInfo {
            is_default: default_name.as_deref() == Some(name.as_str()),
            name,
            status,
        })
        .collect()
}

/// Discover printers installed in the host OS (CUPS on macOS/Linux, PowerShell on Windows).
pub fn discover_os_printers() -> Vec<OsPrinterInfo> {
    #[cfg(target_os = "windows")]
    {
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", "Get-Printer | Select-Object -ExpandProperty Name"])
            .output();
        if let Ok(o) = out {
            if o.status.success() {
                return String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|name| OsPrinterInfo {
                        name: name.to_string(),
                        status: "ready".to_string(),
                        is_default: false,
                    })
                    .collect();
            }
        }
        Vec::new()
    }
    #[cfg(not(target_os = "windows"))]
    {
        let out = std::process::Command::new("lpstat")
            .args(["-p", "-d"])
            .output();
        match out {
            Ok(o) if o.status.success() => {
                parse_lpstat_output(&String::from_utf8_lossy(&o.stdout))
            }
            _ => Vec::new(),
        }
    }
}

async fn list_printers_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<OsPrinterInfo>>, StatusCode> {
    authorize(&headers, &state.security)?;
    Ok(Json(discover_os_printers()))
}

#[derive(Debug, Deserialize)]
pub struct CompatRequest {
    pub printer: PrinterMediaEnvelope,
    pub supply: SupplySpec,
}

async fn compat_check_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CompatRequest>,
) -> Result<Json<CompatibilityReport>, StatusCode> {
    authorize(&headers, &state.security)?;
    Ok(Json(evaluate_supply_compatibility(&req.printer, &req.supply)))
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/documents/validate", post(validate_document_handler))
        .route("/v1/analytics/export.csv", get(export_analytics_csv_handler))
        .route("/v1/jobs/{id}/cancel", post(cancel_job_handler))
        .route("/v1/jobs/{id}/reconcile", post(reconcile_job_handler))
        .route("/v1/rfid/sgtin96/encode", post(encode_sgtin96_handler))
        .route("/v1/cost/unit", post(unit_cost_handler))
        .route("/v1/compat/check", post(compat_check_handler))
        .route("/v1/printers", get(list_printers_handler))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[tokio::test]
    async fn health_rejects_unauthenticated_and_accepts_valid_headers() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        let security = LocalApiSecurityConfig::localhost_default("test-secret-token-0123").unwrap();
        let state = AppState {
            security: Arc::new(security),
            db: Arc::new(Mutex::new(db)),
        };

        let empty_headers = HeaderMap::new();
        assert_eq!(
            health(State(state.clone()), empty_headers).await.unwrap_err(),
            StatusCode::UNAUTHORIZED
        );

        let mut valid_headers = HeaderMap::new();
        valid_headers.insert(
            "authorization",
            HeaderValue::from_static("Bearer test-secret-token-0123"),
        );
        valid_headers.insert("host", HeaderValue::from_static("127.0.0.1:47555"));
        let Json(resp) = health(State(state), valid_headers).await.unwrap();
        assert_eq!(resp.status, "ok");
        assert!(resp.offline_ready);
    }

    #[test]
    fn parses_lpstat_printers_and_default() {
        let sample = "\
printer ApeosPort_Print_C2410SD now printing ApeosPort_Print_C2410SD-64.  enabled since Fri Dec 11 08:00:12 2026
\tLooking for printer.
printer HP_LaserJet_Pro_4003 is idle.  enabled since Wed Nov 25 10:15:10 2026
system default destination: ApeosPort_Print_C2410SD
";
        let list = parse_lpstat_output(sample);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].name, "ApeosPort_Print_C2410SD");
        assert_eq!(list[0].status, "printing");
        assert!(list[0].is_default);
        assert_eq!(list[1].name, "HP_LaserJet_Pro_4003");
        assert_eq!(list[1].status, "idle");
        assert!(!list[1].is_default);
    }
}
