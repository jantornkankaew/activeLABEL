//! Local API security boundary: loopback binding, bearer authentication,
//! Origin/Host DNS-rebinding protection, and telemetry privacy allowlist.

#![forbid(unsafe_code)]

use serde_json::Value;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use thiserror::Error;

pub const DEFAULT_LOCAL_PORT: u16 = 47555;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SecurityError {
    #[error("non-loopback bind address {0} requires explicit remote LAN opt-in")]
    NonLoopbackDenied(IpAddr),
    #[error("auth token must be at least 16 bytes")]
    WeakAuthToken,
    #[error("unauthorized request")]
    Unauthorized,
    #[error("forbidden Host header (DNS rebinding protection): {0}")]
    InvalidHostHeader(String),
    #[error("forbidden Origin header (CSRF protection): {0}")]
    InvalidOriginHeader(String),
    #[error("forbidden local-only field in telemetry payload: {0}")]
    ForbiddenTelemetryField(String),
    #[error("telemetry payload must be a JSON object")]
    InvalidTelemetryShape,
}

#[derive(Debug, Clone)]
pub struct LocalApiSecurityConfig {
    pub bind_addr: SocketAddr,
    pub allow_remote_lan: bool,
    pub auth_token: String,
    pub allowed_hosts: Vec<String>,
    pub allowed_origins: Vec<String>,
}

impl LocalApiSecurityConfig {
    pub fn localhost_default(auth_token: impl Into<String>) -> Result<Self, SecurityError> {
        let cfg = Self {
            bind_addr: SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), DEFAULT_LOCAL_PORT),
            allow_remote_lan: false,
            auth_token: auth_token.into(),
            allowed_hosts: vec![
                format!("127.0.0.1:{DEFAULT_LOCAL_PORT}"),
                format!("localhost:{DEFAULT_LOCAL_PORT}"),
                format!("[::1]:{DEFAULT_LOCAL_PORT}"),
            ],
            allowed_origins: vec![
                "http://localhost".to_string(),
                "http://127.0.0.1".to_string(),
            ],
        };
        cfg.validate()?;
        Ok(cfg)
    }

    pub fn validate(&self) -> Result<(), SecurityError> {
        if !self.bind_addr.ip().is_loopback() && !self.allow_remote_lan {
            return Err(SecurityError::NonLoopbackDenied(self.bind_addr.ip()));
        }
        if self.auth_token.len() < 16 {
            return Err(SecurityError::WeakAuthToken);
        }
        Ok(())
    }

    pub fn verify_request(
        &self,
        bearer_token: Option<&str>,
        host_header: Option<&str>,
        origin_header: Option<&str>,
    ) -> Result<(), SecurityError> {
        let token = bearer_token.ok_or(SecurityError::Unauthorized)?;
        if !constant_time_eq(token.as_bytes(), self.auth_token.as_bytes()) {
            return Err(SecurityError::Unauthorized);
        }

        let host = host_header.ok_or_else(|| SecurityError::InvalidHostHeader(String::new()))?;
        if !self.allowed_hosts.iter().any(|h| h.eq_ignore_ascii_case(host)) {
            return Err(SecurityError::InvalidHostHeader(host.to_string()));
        }

        if let Some(origin) = origin_header {
            let allowed = self
                .allowed_origins
                .iter()
                .any(|prefix| origin == prefix || origin.starts_with(&format!("{prefix}:")));
            if !allowed {
                return Err(SecurityError::InvalidOriginHeader(origin.to_string()));
            }
        }
        Ok(())
    }
}

/// Constant-time byte slice comparison to avoid timing side channels on auth tokens.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

const FORBIDDEN_TELEMETRY_KEYS: &[&str] = &[
    "label_payload",
    "barcode_payload",
    "text_content",
    "epc",
    "epc_hex",
    "tid",
    "serial",
    "raw_image",
    "raw_raster",
    "internal_ip",
    "credential",
    "password",
    "token",
    "private_cost",
    "unit_cost",
];

/// Validates that a telemetry aggregate payload contains no local-only sensitive fields.
pub fn validate_telemetry_payload(payload: &Value) -> Result<(), SecurityError> {
    let obj = payload
        .as_object()
        .ok_or(SecurityError::InvalidTelemetryShape)?;
    for (key, value) in obj {
        let lower = key.to_ascii_lowercase();
        if FORBIDDEN_TELEMETRY_KEYS
            .iter()
            .any(|forbidden| lower == *forbidden)
        {
            return Err(SecurityError::ForbiddenTelemetryField(key.clone()));
        }
        if value.is_object() {
            validate_telemetry_payload(value)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_non_loopback_without_explicit_lan_flag() {
        let mut cfg = LocalApiSecurityConfig::localhost_default("0123456789abcdef").unwrap();
        cfg.bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(0, 0, 0, 0)), DEFAULT_LOCAL_PORT);
        assert!(matches!(
            cfg.validate(),
            Err(SecurityError::NonLoopbackDenied(_))
        ));
    }

    #[test]
    fn enforces_token_host_and_origin_checks() {
        let cfg = LocalApiSecurityConfig::localhost_default("secret-token-123456").unwrap();

        assert_eq!(
            cfg.verify_request(
                Some("secret-token-123456"),
                Some("127.0.0.1:47555"),
                Some("http://localhost:5173")
            ),
            Ok(())
        );

        assert_eq!(
            cfg.verify_request(
                Some("secret-token-123456"),
                Some("evil.example:47555"),
                None
            ),
            Err(SecurityError::InvalidHostHeader(
                "evil.example:47555".to_string()
            ))
        );

        assert_eq!(
            cfg.verify_request(
                Some("secret-token-123456"),
                Some("localhost:47555"),
                Some("https://attacker.example")
            ),
            Err(SecurityError::InvalidOriginHeader(
                "https://attacker.example".to_string()
            ))
        );
    }

    #[test]
    fn telemetry_allowlist_blocks_sensitive_local_fields() {
        let safe = json!({
            "event_id": "evt-1",
            "schema_version": "1.0",
            "printer_id": "pseudo-1",
            "confirmed_qty": 100
        });
        assert_eq!(validate_telemetry_payload(&safe), Ok(()));

        let unsafe_epc = json!({
            "event_id": "evt-2",
            "epc_hex": "3034257BF400B78000000001"
        });
        assert_eq!(
            validate_telemetry_payload(&unsafe_epc),
            Err(SecurityError::ForbiddenTelemetryField(
                "epc_hex".to_string()
            ))
        );
    }
}
