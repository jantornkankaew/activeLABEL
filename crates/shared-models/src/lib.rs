//! Shared physical units, schema versioning, and resolution profiles
//! for the Active 5 Universal Auto-ID Platform.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

/// Millimeters per inch (exact international definition).
pub const MM_PER_INCH: f64 = 25.4;

/// Semantic schema version for documents, events, and profiles.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct SchemaVersion {
    pub major: u16,
    pub minor: u16,
}

impl SchemaVersion {
    pub const fn new(major: u16, minor: u16) -> Self {
        Self { major, minor }
    }
}

/// Physical length in millimeters.
#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Mm(pub f64);

impl Mm {
    pub fn new(value: f64) -> Option<Self> {
        if value.is_finite() {
            Some(Self(value))
        } else {
            None
        }
    }

    pub fn value(self) -> f64 {
        self.0
    }

    pub fn is_positive(self) -> bool {
        self.0.is_finite() && self.0 > 0.0
    }

    pub fn is_non_negative(self) -> bool {
        self.0.is_finite() && self.0 >= 0.0
    }
}

/// Integer printer dot count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Dots(pub u32);

/// Actual printer resolution profile in dots per millimeter (X and Y),
/// avoiding nominal DPI assumptions when hardware axes differ.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct DpiProfile {
    pub dots_per_mm_x: f64,
    pub dots_per_mm_y: f64,
}

impl DpiProfile {
    /// Creates a profile from nominal square DPI (e.g., 203, 300, 600).
    pub fn from_nominal_dpi(dpi: u16) -> Option<Self> {
        if dpi == 0 {
            return None;
        }
        let dpmm = f64::from(dpi) / MM_PER_INCH;
        Some(Self {
            dots_per_mm_x: dpmm,
            dots_per_mm_y: dpmm,
        })
    }

    /// Creates a profile from explicit X and Y dots/mm.
    pub fn from_dots_per_mm(dots_per_mm_x: f64, dots_per_mm_y: f64) -> Option<Self> {
        if dots_per_mm_x.is_finite()
            && dots_per_mm_y.is_finite()
            && dots_per_mm_x > 0.0
            && dots_per_mm_y > 0.0
        {
            Some(Self {
                dots_per_mm_x,
                dots_per_mm_y,
            })
        } else {
            None
        }
    }

    /// Converts a physical X length in mm to rounded integer dots.
    pub fn mm_to_dots_x(self, mm: Mm) -> Option<Dots> {
        mm_to_dots(mm, self.dots_per_mm_x)
    }

    /// Converts a physical Y length in mm to rounded integer dots.
    pub fn mm_to_dots_y(self, mm: Mm) -> Option<Dots> {
        mm_to_dots(mm, self.dots_per_mm_y)
    }
}

fn mm_to_dots(mm: Mm, dots_per_mm: f64) -> Option<Dots> {
    if !mm.is_non_negative() || !dots_per_mm.is_finite() || dots_per_mm <= 0.0 {
        return None;
    }
    let raw = (mm.value() * dots_per_mm).round();
    if raw < 0.0 || raw > f64::from(u32::MAX) {
        return None;
    }
    Some(Dots(raw as u32))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nominal_203_dpi_converts_25_4_mm_to_203_dots() {
        let profile = DpiProfile::from_nominal_dpi(203).expect("valid 203 dpi");
        let dots = profile
            .mm_to_dots_x(Mm::new(25.4).unwrap())
            .expect("valid conversion");
        assert_eq!(dots, Dots(203));
    }

    #[test]
    fn rejects_invalid_dpi_and_negative_mm() {
        assert!(DpiProfile::from_nominal_dpi(0).is_none());
        assert!(DpiProfile::from_dots_per_mm(-8.0, 8.0).is_none());
        let profile = DpiProfile::from_nominal_dpi(300).unwrap();
        assert!(profile.mm_to_dots_x(Mm(-1.0)).is_none());
        assert!(Mm::new(f64::NAN).is_none());
    }
}
