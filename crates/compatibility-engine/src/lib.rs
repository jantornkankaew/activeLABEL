//! Media, ribbon, and RFID compatibility engine.
//! Returns Verified, Conditional, Unknown, or Incompatible with explicit reasons.

#![forbid(unsafe_code)]

use printer_abstraction::ThermalMethod;
use serde::{Deserialize, Serialize};
use shared_models::Mm;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompatibilityResult {
    Verified,
    Conditional,
    Unknown,
    Incompatible,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PrinterMediaEnvelope {
    pub max_width_mm: Mm,
    pub max_od_mm: Mm,
    pub supports_direct_thermal: bool,
    pub supports_thermal_transfer: bool,
    pub supports_rfid_uhf: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SupplySpec {
    pub width_mm: Mm,
    pub roll_od_mm: Mm,
    pub required_method: ThermalMethod,
    pub has_rfid_inlay: bool,
    pub hardware_tested: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompatibilityReport {
    pub result: CompatibilityResult,
    pub reasons: Vec<String>,
}

pub fn evaluate_supply_compatibility(
    printer: &PrinterMediaEnvelope,
    supply: &SupplySpec,
) -> CompatibilityReport {
    let mut reasons = Vec::new();

    if supply.width_mm.value() > printer.max_width_mm.value() {
        reasons.push(format!(
            "Supply width {:.1}mm exceeds printer max {:.1}mm",
            supply.width_mm.value(),
            printer.max_width_mm.value()
        ));
    }
    if supply.roll_od_mm.value() > printer.max_od_mm.value() {
        reasons.push(format!(
            "Roll OD {:.1}mm exceeds printer max {:.1}mm",
            supply.roll_od_mm.value(),
            printer.max_od_mm.value()
        ));
    }
    match supply.required_method {
        ThermalMethod::DirectThermal if !printer.supports_direct_thermal => {
            reasons.push("Printer does not support direct thermal".to_string());
        }
        ThermalMethod::ThermalTransfer if !printer.supports_thermal_transfer => {
            reasons.push("Printer does not support thermal transfer".to_string());
        }
        _ => {}
    }
    if supply.has_rfid_inlay && !printer.supports_rfid_uhf {
        reasons.push("Printer does not have UHF RFID encoder".to_string());
    }

    if !reasons.is_empty() {
        return CompatibilityReport {
            result: CompatibilityResult::Incompatible,
            reasons,
        };
    }

    if supply.has_rfid_inlay && !supply.hardware_tested {
        return CompatibilityReport {
            result: CompatibilityResult::Conditional,
            reasons: vec![
                "Dimensions fit, but RFID inlay requires physical calibration/yield verification (chip model alone is insufficient)".to_string(),
            ],
        };
    }

    if !supply.hardware_tested {
        return CompatibilityReport {
            result: CompatibilityResult::Unknown,
            reasons: vec!["Dimensions fit; not yet hardware-verified on this model".to_string()],
        };
    }

    CompatibilityReport {
        result: CompatibilityResult::Verified,
        reasons: vec!["Dimensions, thermal method, and test evidence match".to_string()],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_physical_limits_and_rfid_evidence() {
        let printer = PrinterMediaEnvelope {
            max_width_mm: Mm(108.0),
            max_od_mm: Mm(127.0),
            supports_direct_thermal: true,
            supports_thermal_transfer: true,
            supports_rfid_uhf: true,
        };

        let rfid_untested = SupplySpec {
            width_mm: Mm(100.0),
            roll_od_mm: Mm(110.0),
            required_method: ThermalMethod::ThermalTransfer,
            has_rfid_inlay: true,
            hardware_tested: false,
        };
        assert_eq!(
            evaluate_supply_compatibility(&printer, &rfid_untested).result,
            CompatibilityResult::Conditional
        );

        let too_wide = SupplySpec {
            width_mm: Mm(120.0),
            ..rfid_untested
        };
        assert_eq!(
            evaluate_supply_compatibility(&printer, &too_wide).result,
            CompatibilityResult::Incompatible
        );
    }
}
