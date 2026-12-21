//! Offline supply inventory position, reorder point, and physical reconciliation.
//! Never silently turns estimated usage into verified physical stock.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StockStatus {
    pub sku: String,
    pub verified_on_hand: f64,
    pub inbound_orders: f64,
    pub allocated: f64,
    pub estimated_unreconciled_usage: f64,
    pub daily_demand: f64,
    pub lead_time_days: f64,
    pub safety_stock: f64,
    pub target_stock: f64,
}

impl StockStatus {
    pub fn inventory_position(&self) -> f64 {
        self.verified_on_hand + self.inbound_orders - self.allocated
    }

    pub fn reorder_point(&self) -> f64 {
        (self.daily_demand * self.lead_time_days) + self.safety_stock
    }

    pub fn needs_reorder(&self) -> bool {
        self.inventory_position() <= self.reorder_point()
    }

    pub fn recommended_order_qty(&self) -> f64 {
        if self.needs_reorder() {
            (self.target_stock - self.inventory_position()).max(0.0)
        } else {
            0.0
        }
    }

    /// Applies an explicit physical stock count, clearing unreconciled estimates.
    pub fn apply_physical_reconciliation(&mut self, counted_on_hand: f64) {
        self.verified_on_hand = counted_on_hand.max(0.0);
        self.estimated_unreconciled_usage = 0.0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reorder_point_and_reconciliation_keep_estimates_separate() {
        let mut stock = StockStatus {
            sku: "LBL-100x50".to_string(),
            verified_on_hand: 20.0,
            inbound_orders: 5.0,
            allocated: 10.0,
            estimated_unreconciled_usage: 4.0,
            daily_demand: 3.0,
            lead_time_days: 5.0,
            safety_stock: 5.0,
            target_stock: 50.0,
        };
        assert_eq!(stock.inventory_position(), 15.0);
        assert_eq!(stock.reorder_point(), 20.0);
        assert!(stock.needs_reorder());
        assert_eq!(stock.recommended_order_qty(), 35.0);

        stock.apply_physical_reconciliation(40.0);
        assert_eq!(stock.verified_on_hand, 40.0);
        assert_eq!(stock.estimated_unreconciled_usage, 0.0);
    }
}
