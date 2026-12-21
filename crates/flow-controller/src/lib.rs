//! Per-printer adaptive flow controller implementing L0-L3 feedback rules
//! and dual label/byte limits from MASTER_PLAN.md §4.

#![forbid(unsafe_code)]

use printer_abstraction::{FeedbackLevel, PrinterCapabilities};
use shared_models::{Mm, MM_PER_INCH};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DispatchDecision {
    Allow,
    WaitBufferFull,
    WaitLabelWindow,
    StoppedOnError,
}

#[derive(Debug, Clone)]
pub struct FlowController {
    feedback_level: FeedbackLevel,
    max_in_flight_labels: u16,
    max_in_flight_bytes: usize,
    in_flight_labels: u16,
    in_flight_bytes: usize,
    halted: bool,
}

impl FlowController {
    pub fn new(caps: &PrinterCapabilities, max_in_flight_bytes: usize) -> Self {
        let initial_labels = match caps.feedback_level {
            FeedbackLevel::L0NoFeedback => 1,
            FeedbackLevel::L1ReadyBusyError => caps.max_prefill_labels.clamp(1, 2),
            FeedbackLevel::L2BufferFeedback | FeedbackLevel::L3CompletionFeedback => {
                caps.max_prefill_labels.max(1)
            }
        };
        Self {
            feedback_level: caps.feedback_level,
            max_in_flight_labels: initial_labels,
            max_in_flight_bytes: max_in_flight_bytes.max(1),
            in_flight_labels: 0,
            in_flight_bytes: 0,
            halted: false,
        }
    }

    pub fn can_dispatch(&self, payload_bytes: usize) -> DispatchDecision {
        if self.halted {
            return DispatchDecision::StoppedOnError;
        }
        if self.in_flight_labels >= self.max_in_flight_labels {
            return DispatchDecision::WaitLabelWindow;
        }
        if self.in_flight_bytes.saturating_add(payload_bytes) > self.max_in_flight_bytes {
            return DispatchDecision::WaitBufferFull;
        }
        DispatchDecision::Allow
    }

    pub fn on_dispatched(&mut self, payload_bytes: usize) {
        self.in_flight_labels = self.in_flight_labels.saturating_add(1);
        self.in_flight_bytes = self.in_flight_bytes.saturating_add(payload_bytes);
        // Note: A successful write NEVER increases max_in_flight_labels.
    }

    /// Handles confirmed completion (L3) or verified buffer release (L2).
    pub fn on_confirmed_completion(&mut self, labels: u16, bytes: usize) {
        self.in_flight_labels = self.in_flight_labels.saturating_sub(labels);
        self.in_flight_bytes = self.in_flight_bytes.saturating_sub(bytes);
        if matches!(
            self.feedback_level,
            FeedbackLevel::L2BufferFeedback | FeedbackLevel::L3CompletionFeedback
        ) {
            self.max_in_flight_labels = self.max_in_flight_labels.saturating_add(1).min(16);
        }
    }

    /// Handles calibrated pacing release for L0/L1 without expanding the window.
    pub fn on_paced_release(&mut self, labels: u16, bytes: usize) {
        self.in_flight_labels = self.in_flight_labels.saturating_sub(labels);
        self.in_flight_bytes = self.in_flight_bytes.saturating_sub(bytes);
    }

    pub fn on_congestion(&mut self) {
        self.max_in_flight_labels = (self.max_in_flight_labels / 2).max(1);
    }

    pub fn on_error(&mut self) {
        self.halted = true;
    }

    pub fn resume(&mut self) {
        self.halted = false;
    }

    pub fn max_in_flight_labels(&self) -> u16 {
        self.max_in_flight_labels
    }
}

/// Estimates mechanical print time in milliseconds: (pitch_mm / (speed_ips * 25.4)) * 1000.
pub fn estimate_mechanical_time_ms(pitch_mm: Mm, speed_ips: f64) -> Option<f64> {
    if !pitch_mm.is_positive() || !speed_ips.is_finite() || speed_ips <= 0.0 {
        return None;
    }
    Some((pitch_mm.value() / (speed_ips * MM_PER_INCH)) * 1000.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use printer_abstraction::{RfidCapabilities, ThermalMethod};
    use shared_models::DpiProfile;

    fn caps_with_level(level: FeedbackLevel) -> PrinterCapabilities {
        PrinterCapabilities {
            feedback_level: level,
            dpi_profile: DpiProfile::from_nominal_dpi(203).unwrap(),
            thermal_method: ThermalMethod::DirectThermal,
            supports_copy_command: false,
            supports_compression: false,
            supports_status_query: level != FeedbackLevel::L0NoFeedback,
            max_raster_bytes: Some(512 * 1024),
            max_prefill_labels: 4,
            rfid: RfidCapabilities::default(),
        }
    }

    #[test]
    fn l0_never_expands_window_and_enforces_dual_limits() {
        let mut fc = FlowController::new(&caps_with_level(FeedbackLevel::L0NoFeedback), 1024);
        assert_eq!(fc.max_in_flight_labels(), 1);
        assert_eq!(fc.can_dispatch(512), DispatchDecision::Allow);
        fc.on_dispatched(512);
        assert_eq!(fc.can_dispatch(512), DispatchDecision::WaitLabelWindow);
        fc.on_paced_release(1, 512);
        assert_eq!(fc.max_in_flight_labels(), 1);
        assert_eq!(fc.can_dispatch(2048), DispatchDecision::WaitBufferFull);
    }

    #[test]
    fn l3_advances_window_on_confirmed_completion_and_stops_on_error() {
        let mut fc =
            FlowController::new(&caps_with_level(FeedbackLevel::L3CompletionFeedback), 8192);
        let initial = fc.max_in_flight_labels();
        fc.on_dispatched(100);
        fc.on_confirmed_completion(1, 100);
        assert_eq!(fc.max_in_flight_labels(), initial + 1);

        fc.on_error();
        assert_eq!(fc.can_dispatch(100), DispatchDecision::StoppedOnError);
    }

    #[test]
    fn mechanical_time_formula_matches_master_plan() {
        let ms = estimate_mechanical_time_ms(Mm(25.4), 2.0).unwrap();
        assert!((ms - 500.0).abs() < 1e-9);
    }
}
