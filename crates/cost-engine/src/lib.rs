//! Offline cost intelligence: media/ribbon distance, cost per usable label/tag,
//! 3/5-year TCO without double-counting depreciation, and ROI payback.

#![forbid(unsafe_code)]

use printer_abstraction::ThermalMethod;
use serde::{Deserialize, Serialize};
use shared_models::Mm;
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum CostError {
    #[error("yield must be in (0.0, 1.0], got {0}")]
    InvalidYield(f64),
    #[error("invalid negative or non-finite input")]
    InvalidInput,
}

/// Media distance in meters ≈ physical_rows_fed * pitch_mm / 1000 + setup_waste_m.
pub fn estimate_media_meters(
    physical_rows_fed: u64,
    pitch_mm: Mm,
    setup_waste_m: f64,
) -> Result<f64, CostError> {
    if !pitch_mm.is_positive() || !setup_waste_m.is_finite() || setup_waste_m < 0.0 {
        return Err(CostError::InvalidInput);
    }
    Ok((physical_rows_fed as f64) * pitch_mm.value() / 1000.0 + setup_waste_m)
}

/// Ribbon distance in meters follows media advance for thermal transfer (minus ribbon-save),
/// and is strictly 0.0 for direct thermal.
pub fn estimate_ribbon_meters(
    method: ThermalMethod,
    media_meters: f64,
    ribbon_save_ratio: f64,
) -> Result<f64, CostError> {
    if !media_meters.is_finite()
        || media_meters < 0.0
        || !ribbon_save_ratio.is_finite()
        || !(0.0..1.0).contains(&ribbon_save_ratio)
    {
        return Err(CostError::InvalidInput);
    }
    match method {
        ThermalMethod::DirectThermal => Ok(0.0),
        ThermalMethod::ThermalTransfer => Ok(media_meters * (1.0 - ribbon_save_ratio)),
    }
}

/// Expected variable cost per good item = c / y (where y in (0, 1]).
pub fn cost_per_good_item(variable_cost_per_attempt: f64, yield_rate: f64) -> Result<f64, CostError> {
    if !variable_cost_per_attempt.is_finite() || variable_cost_per_attempt < 0.0 {
        return Err(CostError::InvalidInput);
    }
    if !yield_rate.is_finite() || yield_rate <= 0.0 || yield_rate > 1.0 {
        return Err(CostError::InvalidYield(yield_rate));
    }
    Ok(variable_cost_per_attempt / yield_rate)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TcoInputs {
    pub capex: f64,
    pub residual_value: f64,
    pub monthly_media_and_ribbon: f64,
    pub monthly_maintenance_and_printhead: f64,
    pub monthly_labor_and_energy: f64,
    pub months: u16,
}

/// Cash-based TCO over `months` (avoids double counting capex and depreciation).
pub fn calculate_tco(inputs: &TcoInputs) -> Result<f64, CostError> {
    let vals = [
        inputs.capex,
        inputs.residual_value,
        inputs.monthly_media_and_ribbon,
        inputs.monthly_maintenance_and_printhead,
        inputs.monthly_labor_and_energy,
    ];
    if vals.iter().any(|v| !v.is_finite() || *v < 0.0) {
        return Err(CostError::InvalidInput);
    }
    let recurring = (inputs.monthly_media_and_ribbon
        + inputs.monthly_maintenance_and_printhead
        + inputs.monthly_labor_and_energy)
        * f64::from(inputs.months);
    Ok((inputs.capex - inputs.residual_value).max(0.0) + recurring)
}

/// Payback in months = incremental_capex / positive_monthly_savings.
pub fn payback_months(incremental_capex: f64, monthly_savings: f64) -> Option<f64> {
    if !incremental_capex.is_finite()
        || incremental_capex < 0.0
        || !monthly_savings.is_finite()
        || monthly_savings <= 0.0
    {
        return None;
    }
    Some(incremental_capex / monthly_savings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_ribbon_and_yield_cost_formulas_match_master_plan() {
        let media = estimate_media_meters(1000, Mm(50.0), 1.5).unwrap();
        assert!((media - 51.5).abs() < 1e-9);

        assert_eq!(
            estimate_ribbon_meters(ThermalMethod::DirectThermal, media, 0.0).unwrap(),
            0.0
        );
        assert!(
            (estimate_ribbon_meters(ThermalMethod::ThermalTransfer, media, 0.1).unwrap() - 46.35)
                .abs()
                < 1e-9
        );

        let good_cost = cost_per_good_item(0.80, 0.80).unwrap();
        assert!((good_cost - 1.0).abs() < 1e-9);
        assert!(matches!(
            cost_per_good_item(0.80, 0.0),
            Err(CostError::InvalidYield(_))
        ));
    }

    #[test]
    fn tco_and_payback_avoid_double_counting() {
        let tco = calculate_tco(&TcoInputs {
            capex: 30_000.0,
            residual_value: 2_000.0,
            monthly_media_and_ribbon: 5_000.0,
            monthly_maintenance_and_printhead: 500.0,
            monthly_labor_and_energy: 500.0,
            months: 36,
        })
        .unwrap();
        assert!((tco - (28_000.0 + 36.0 * 6_000.0)).abs() < 1e-9);
        assert!((payback_months(12_000.0, 2_000.0).unwrap() - 6.0).abs() < 1e-9);
        assert!(payback_months(12_000.0, 0.0).is_none());
    }
}
