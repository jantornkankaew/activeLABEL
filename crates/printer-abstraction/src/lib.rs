//! Capability-based printer abstraction, printer profiles, and durable job state definitions.
//! Printer-specific protocols (ZPL, TSPL, etc.) live in separate adapter crates.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use shared_models::{DpiProfile, Mm, SchemaVersion};

pub const CURRENT_PROFILE_SCHEMA: SchemaVersion = SchemaVersion::new(1, 0);

/// Independent feedback capability levels defined in MASTER_PLAN.md §4.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum FeedbackLevel {
    /// L0: No feedback; transport backpressure and calibrated conservative limits only.
    L0NoFeedback,
    /// L1: Ready/busy/error status only.
    L1ReadyBusyError,
    /// L2: Reliable buffer/queue feedback.
    L2BufferFeedback,
    /// L3: Correlated per-label completion feedback.
    L3CompletionFeedback,
}

/// Verification status of a printer profile's real-world capability claims.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum VerificationStatus {
    Untested,
    SimulatorVerified,
    HardwareVerified,
}

/// Thermal printing method.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ThermalMethod {
    DirectThermal,
    ThermalTransfer,
}

/// RFID capability flags for print-and-encode hardware.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RfidCapabilities {
    pub supports_uhf: bool,
    pub supports_read_after_write: bool,
    pub lock_kill_disabled_by_default: bool,
}

impl Default for RfidCapabilities {
    fn default() -> Self {
        Self {
            supports_uhf: false,
            supports_read_after_write: false,
            lock_kill_disabled_by_default: true,
        }
    }
}

/// Explicit, evidence-backed printer capabilities (never inferred from brand alone).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PrinterCapabilities {
    pub feedback_level: FeedbackLevel,
    pub dpi_profile: DpiProfile,
    pub thermal_method: ThermalMethod,
    pub supports_copy_command: bool,
    pub supports_compression: bool,
    pub supports_status_query: bool,
    pub max_raster_bytes: Option<usize>,
    pub max_prefill_labels: u16,
    pub rfid: RfidCapabilities,
}

/// Versioned printer profile stored in the local profile registry.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PrinterProfile {
    pub schema_version: SchemaVersion,
    pub id: String,
    pub name: String,
    pub brand: String,
    pub model: String,
    pub adapter_id: String,
    pub calibrated_speed_ips: f64,
    pub default_pitch_mm: Mm,
    pub verification_status: VerificationStatus,
    pub capabilities: PrinterCapabilities,
}

/// Durable print job lifecycle states from MASTER_PLAN.md §4.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobState {
    Pending,
    Rendered,
    Queued,
    Sending,
    Submitted,
    Confirmed,
    Unknown,
    Failed,
    Cancelled,
}

impl JobState {
    /// Returns true if the job is in a terminal state that does not require active transmission.
    pub fn is_terminal(self) -> bool {
        matches!(self, Self::Confirmed | Self::Failed | Self::Cancelled)
    }

    /// Returns true when delivery outcome is uncertain and must not be blindly retried.
    pub fn requires_reconciliation(self) -> bool {
        matches!(self, Self::Unknown)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_state_requires_reconciliation_and_is_not_terminal() {
        assert!(JobState::Unknown.requires_reconciliation());
        assert!(!JobState::Unknown.is_terminal());
        assert!(JobState::Confirmed.is_terminal());
        assert!(!JobState::Submitted.is_terminal());
    }

    #[test]
    fn printer_profile_round_trips_json() {
        let profile = PrinterProfile {
            schema_version: CURRENT_PROFILE_SCHEMA,
            id: "zpl-203-sim".to_string(),
            name: "Zebra Sim 203".to_string(),
            brand: "Generic".to_string(),
            model: "ZPL-Sim".to_string(),
            adapter_id: "zpl".to_string(),
            calibrated_speed_ips: 4.0,
            default_pitch_mm: Mm(53.0),
            verification_status: VerificationStatus::Untested,
            capabilities: PrinterCapabilities {
                feedback_level: FeedbackLevel::L0NoFeedback,
                dpi_profile: DpiProfile::from_nominal_dpi(203).unwrap(),
                thermal_method: ThermalMethod::DirectThermal,
                supports_copy_command: false,
                supports_compression: false,
                supports_status_query: false,
                max_raster_bytes: Some(512 * 1024),
                max_prefill_labels: 1,
                rfid: RfidCapabilities::default(),
            },
        };

        let json = serde_json::to_string(&profile).expect("serialize");
        let parsed: PrinterProfile = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(parsed.id, profile.id);
        assert_eq!(parsed.schema_version, profile.schema_version);
        assert_eq!(parsed.capabilities.feedback_level, profile.capabilities.feedback_level);
        assert!(
            (parsed.capabilities.dpi_profile.dots_per_mm_x
                - profile.capabilities.dpi_profile.dots_per_mm_x)
                .abs()
                < 1e-12
        );
        assert!(parsed.capabilities.rfid.lock_kill_disabled_by_default);
    }
}
