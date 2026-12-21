//! Integer-dot barcode module generator and quiet-zone validator.
//! Never applies dithering or sub-pixel interpolation to barcode modules.

#![forbid(unsafe_code)]

use raster_engine::RasterBuffer;
use shared_models::{DpiProfile, Mm};
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum BarcodeError {
    #[error("payload must not be empty")]
    EmptyPayload,
    #[error("unsupported character '{0}' for symbology")]
    UnsupportedCharacter(char),
    #[error("invalid EAN-13 payload: expected 12 or 13 ASCII digits")]
    InvalidEan13Length,
    #[error("invalid EAN-13 check digit: expected {expected}, got {actual}")]
    InvalidEan13CheckDigit { expected: u8, actual: u8 },
    #[error("narrow bar width {0} mm is smaller than 1 dot at current DPI")]
    NarrowBarBelowOneDot(f64),
    #[error("barcode height must be at least 1 dot")]
    InvalidHeight,
    #[error("barcode + required quiet zones ({required_dots} dots) exceed available canvas ({available_dots} dots)")]
    InsufficientSpaceOrQuietZone {
        required_dots: u32,
        available_dots: u32,
    },
}

/// Code 128B module widths (6 elements per symbol: bar, space, bar, space, bar, space),
/// values 0..=105, plus Stop symbol (106, 7 elements).
const CODE128_PATTERNS: &[&[u8]] = &[
    &[2,1,2,2,2,2], &[2,2,2,1,2,2], &[2,2,2,2,2,1], &[1,2,1,2,2,3], &[1,2,1,3,2,2],
    &[1,3,1,2,2,2], &[1,2,2,2,1,3], &[1,2,2,3,1,2], &[1,3,2,2,1,2], &[2,2,1,2,1,3],
    &[2,2,1,3,1,2], &[2,3,1,2,1,2], &[1,1,2,2,3,2], &[1,2,2,1,3,2], &[1,2,2,2,3,1],
    &[1,1,3,2,2,2], &[1,2,3,1,2,2], &[1,2,3,2,2,1], &[2,2,3,2,1,1], &[2,2,1,1,3,2],
    &[2,2,1,2,3,1], &[2,1,3,2,1,2], &[2,2,3,1,1,2], &[3,1,2,1,3,1], &[3,1,1,2,2,2],
    &[3,2,1,1,2,2], &[3,2,1,2,2,1], &[3,1,2,2,1,2], &[3,2,2,1,1,2], &[3,2,2,2,1,1],
    &[2,1,2,1,2,3], &[2,1,2,3,2,1], &[2,3,2,1,2,1], &[1,1,1,3,2,3], &[1,3,1,1,2,3],
    &[1,3,1,3,2,1], &[1,1,2,3,1,3], &[1,3,2,1,1,3], &[1,3,2,3,1,1], &[2,1,1,3,1,3],
    &[2,3,1,1,1,3], &[2,3,1,3,1,1], &[1,1,2,1,3,3], &[1,1,2,3,3,1], &[1,3,2,1,3,1],
    &[1,1,3,1,2,3], &[1,1,3,3,2,1], &[1,3,3,1,2,1], &[3,1,3,1,2,1], &[2,1,1,3,3,1],
    &[2,3,1,1,3,1], &[2,1,3,1,1,3], &[2,1,3,3,1,1], &[2,1,3,1,3,1], &[3,1,1,1,2,3],
    &[3,1,1,3,2,1], &[3,3,1,1,2,1], &[3,1,2,1,1,3], &[3,1,2,3,1,1], &[3,3,2,1,1,1],
    &[3,1,4,1,1,1], &[2,2,1,4,1,1], &[4,3,1,1,1,1], &[1,1,1,2,2,4], &[1,1,1,4,2,2],
    &[1,2,1,1,2,4], &[1,2,1,4,2,1], &[1,4,1,1,2,2], &[1,4,1,2,2,1], &[1,1,2,2,1,4],
    &[1,1,2,4,1,2], &[1,2,2,1,1,4], &[1,2,2,4,1,1], &[1,4,2,1,1,2], &[1,4,2,2,1,1],
    &[2,4,1,2,1,1], &[2,2,1,1,1,4], &[4,1,3,1,1,1], &[2,4,1,1,1,2], &[1,3,4,1,1,1],
    &[1,1,1,2,4,2], &[1,2,1,1,4,2], &[1,2,1,2,4,1], &[1,1,4,2,1,2], &[1,2,4,1,1,2],
    &[1,2,4,2,1,1], &[4,1,1,2,1,2], &[4,2,1,1,1,2], &[4,2,1,2,1,1], &[2,1,2,1,4,1],
    &[2,1,4,1,2,1], &[4,1,2,1,2,1], &[1,1,1,1,4,3], &[1,1,1,3,4,1], &[1,3,1,1,4,1],
    &[1,1,4,1,1,3], &[1,1,4,3,1,1], &[4,1,1,1,1,3], &[4,1,1,3,1,1], &[1,1,3,1,4,1],
    &[1,1,4,1,3,1], &[3,1,1,1,4,1], &[4,1,1,1,3,1], &[2,1,1,4,1,2], &[2,1,1,2,1,4],
    &[2,1,1,2,3,2], &[2,3,3,1,1,1,2],
];

const START_B: usize = 104;
const STOP: usize = 106;

/// Encodes an ASCII Code 128B payload into a sequence of module booleans (`true` = bar).
pub fn encode_code128b_modules(payload: &str) -> Result<Vec<bool>, BarcodeError> {
    if payload.is_empty() {
        return Err(BarcodeError::EmptyPayload);
    }

    let mut codes = Vec::with_capacity(payload.len() + 3);
    codes.push(START_B);
    let mut checksum: usize = START_B;

    for (idx, ch) in payload.chars().enumerate() {
        let ascii = ch as u32;
        if !(32..=126).contains(&ascii) {
            return Err(BarcodeError::UnsupportedCharacter(ch));
        }
        let code = (ascii - 32) as usize;
        codes.push(code);
        checksum += (idx + 1) * code;
    }

    codes.push(checksum % 103);
    codes.push(STOP);

    let mut modules = Vec::new();
    for code in codes {
        let pattern = CODE128_PATTERNS[code];
        for (i, &width) in pattern.iter().enumerate() {
            let is_bar = i % 2 == 0;
            for _ in 0..width {
                modules.push(is_bar);
            }
        }
    }
    Ok(modules)
}

/// Computes the EAN-13 check digit for a 12-digit ASCII string.
pub fn compute_ean13_check_digit(digits12: &str) -> Result<u8, BarcodeError> {
    if digits12.len() != 12 || !digits12.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BarcodeError::InvalidEan13Length);
    }
    let sum: u32 = digits12
        .bytes()
        .enumerate()
        .map(|(i, b)| {
            let d = u32::from(b - b'0');
            if i % 2 == 0 {
                d
            } else {
                d * 3
            }
        })
        .sum();
    Ok(((10 - (sum % 10)) % 10) as u8)
}

/// Validates a 12- or 13-digit EAN-13 payload and returns the full 13-digit string.
pub fn validate_ean13(payload: &str) -> Result<String, BarcodeError> {
    if !payload.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BarcodeError::InvalidEan13Length);
    }
    match payload.len() {
        12 => {
            let cd = compute_ean13_check_digit(payload)?;
            Ok(format!("{payload}{cd}"))
        }
        13 => {
            let expected = compute_ean13_check_digit(&payload[..12])?;
            let actual = payload.as_bytes()[12] - b'0';
            if expected != actual {
                return Err(BarcodeError::InvalidEan13CheckDigit { expected, actual });
            }
            Ok(payload.to_string())
        }
        _ => Err(BarcodeError::InvalidEan13Length),
    }
}

/// Renders a 1D module pattern onto `RasterBuffer` using exact integer-dot widths
/// and enforces >= 10x narrow-bar quiet zones on both left and right.
pub fn render_1d_modules_on_raster(
    raster: &mut RasterBuffer,
    modules: &[bool],
    x_mm: Mm,
    y_mm: Mm,
    narrow_bar_mm: Mm,
    height_mm: Mm,
    dpi: DpiProfile,
) -> Result<(u32, u32), BarcodeError> {
    let raw_module_dots = (narrow_bar_mm.value() * dpi.dots_per_mm_x).floor();
    if !raw_module_dots.is_finite() || raw_module_dots < 1.0 {
        return Err(BarcodeError::NarrowBarBelowOneDot(narrow_bar_mm.value()));
    }
    let module_dots = raw_module_dots as u32;
    let height_dots = dpi
        .mm_to_dots_y(height_mm)
        .map(|d| d.0)
        .unwrap_or(0);
    if height_dots == 0 {
        return Err(BarcodeError::InvalidHeight);
    }

    let x_start = dpi.mm_to_dots_x(x_mm).map(|d| d.0).unwrap_or(0);
    let y_start = dpi.mm_to_dots_y(y_mm).map(|d| d.0).unwrap_or(0);

    let quiet_zone_dots = 10 * module_dots;
    let bars_width_dots = (modules.len() as u32).saturating_mul(module_dots);
    let total_required_x = x_start
        .saturating_add(quiet_zone_dots)
        .saturating_add(bars_width_dots)
        .saturating_add(quiet_zone_dots);

    if total_required_x > raster.width_dots || y_start.saturating_add(height_dots) > raster.height_dots {
        return Err(BarcodeError::InsufficientSpaceOrQuietZone {
            required_dots: total_required_x,
            available_dots: raster.width_dots,
        });
    }

    let bars_x = x_start + quiet_zone_dots;
    for (i, &is_bar) in modules.iter().enumerate() {
        if is_bar {
            raster.fill_rect_dots(
                bars_x + (i as u32) * module_dots,
                y_start,
                module_dots,
                height_dots,
                true,
            );
        }
    }

    Ok((bars_width_dots, height_dots))
}

/// Renders a 2D barcode module matrix (e.g. QR / DataMatrix) onto `RasterBuffer`
/// using exact integer-dot square modules and a 4-module quiet zone on all sides.
pub fn render_2d_matrix_on_raster(
    raster: &mut RasterBuffer,
    matrix: &[bool],
    cols: u32,
    rows: u32,
    x_mm: Mm,
    y_mm: Mm,
    module_mm: Mm,
    dpi: DpiProfile,
) -> Result<(u32, u32), BarcodeError> {
    if cols == 0 || rows == 0 || matrix.len() != (cols as usize) * (rows as usize) {
        return Err(BarcodeError::EmptyPayload);
    }
    let raw_module = (module_mm.value() * dpi.dots_per_mm_x).floor();
    if !raw_module.is_finite() || raw_module < 1.0 {
        return Err(BarcodeError::NarrowBarBelowOneDot(module_mm.value()));
    }
    let module_dots = raw_module as u32;
    let quiet = 4 * module_dots;
    let x_start = dpi.mm_to_dots_x(x_mm).map(|d| d.0).unwrap_or(0);
    let y_start = dpi.mm_to_dots_y(y_mm).map(|d| d.0).unwrap_or(0);

    let req_w = x_start
        .saturating_add(quiet * 2)
        .saturating_add(cols.saturating_mul(module_dots));
    let req_h = y_start
        .saturating_add(quiet * 2)
        .saturating_add(rows.saturating_mul(module_dots));

    if req_w > raster.width_dots || req_h > raster.height_dots {
        return Err(BarcodeError::InsufficientSpaceOrQuietZone {
            required_dots: req_w.max(req_h),
            available_dots: raster.width_dots.min(raster.height_dots),
        });
    }

    let ox = x_start + quiet;
    let oy = y_start + quiet;
    for r in 0..rows {
        for c in 0..cols {
            if matrix[(r as usize) * (cols as usize) + (c as usize)] {
                raster.fill_rect_dots(
                    ox + c * module_dots,
                    oy + r * module_dots,
                    module_dots,
                    module_dots,
                    true,
                );
            }
        }
    }

    Ok((cols * module_dots, rows * module_dots))
}

#[cfg(test)]
mod tests {
    use super::*;
    use raster_engine::{BitOrder, Polarity};

    #[test]
    fn code128b_renders_exact_integer_modules_and_quiet_zone() {
        let modules = encode_code128b_modules("A5-001").unwrap();
        // Start + 6 chars + checksum + stop => 8*11 + 13 = 101 modules
        assert_eq!(modules.len(), 101);

        let dpi = DpiProfile::from_nominal_dpi(203).unwrap();
        let mut raster = RasterBuffer::new(400, 120, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();

        let (bw, bh) = render_1d_modules_on_raster(
            &mut raster,
            &modules,
            Mm(2.0),
            Mm(2.0),
            Mm(0.25), // floor(0.25 * 7.992) = 1 dot? Wait: 0.25*7.992 = 1.998 -> floor = 1 dot
            Mm(10.0),
            dpi,
        )
        .unwrap();

        assert_eq!(bw, 101);
        assert!(bh > 0);
        // Left quiet zone must remain white
        let x_start = dpi.mm_to_dots_x(Mm(2.0)).unwrap().0;
        let y_start = dpi.mm_to_dots_y(Mm(2.0)).unwrap().0;
        assert_eq!(raster.get_pixel(x_start, y_start), Some(false));
        // First bar of START_B (width 2) starts after 10*1 = 10 quiet-zone dots
        assert_eq!(raster.get_pixel(x_start + 10, y_start), Some(true));
    }

    #[test]
    fn rejects_impossible_narrow_bar_and_insufficient_quiet_zone() {
        let modules = encode_code128b_modules("TEST").unwrap();
        let dpi = DpiProfile::from_nominal_dpi(203).unwrap();
        let mut raster = RasterBuffer::new(100, 80, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();

        let err_narrow = render_1d_modules_on_raster(
            &mut raster,
            &modules,
            Mm(1.0),
            Mm(1.0),
            Mm(0.05),
            Mm(5.0),
            dpi,
        )
        .unwrap_err();
        assert!(matches!(err_narrow, BarcodeError::NarrowBarBelowOneDot(_)));

        let err_space = render_1d_modules_on_raster(
            &mut raster,
            &modules,
            Mm(1.0),
            Mm(1.0),
            Mm(0.25),
            Mm(5.0),
            dpi,
        )
        .unwrap_err();
        assert!(matches!(
            err_space,
            BarcodeError::InsufficientSpaceOrQuietZone { .. }
        ));
    }

    #[test]
    fn ean13_check_digit_validation() {
        assert_eq!(validate_ean13("400638133393").unwrap(), "4006381333931");
        assert_eq!(validate_ean13("4006381333931").unwrap(), "4006381333931");
        assert_eq!(
            validate_ean13("4006381333932").unwrap_err(),
            BarcodeError::InvalidEan13CheckDigit {
                expected: 1,
                actual: 2
            }
        );
    }

    #[test]
    fn matrix_2d_renders_integer_modules_and_enforces_4_module_quiet_zone() {
        let dpi = DpiProfile::from_nominal_dpi(203).unwrap();
        let mut raster = RasterBuffer::new(100, 100, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        let matrix = vec![true, false, false, true];
        let (w, h) = render_2d_matrix_on_raster(
            &mut raster,
            &matrix,
            2,
            2,
            Mm(1.0),
            Mm(1.0),
            Mm(0.25),
            dpi,
        )
        .unwrap();
        assert_eq!(w, 2);
        assert_eq!(h, 2);
        let x0 = dpi.mm_to_dots_x(Mm(1.0)).unwrap().0;
        let y0 = dpi.mm_to_dots_y(Mm(1.0)).unwrap().0;
        assert_eq!(raster.get_pixel(x0, y0), Some(false));
        assert_eq!(raster.get_pixel(x0 + 4, y0 + 4), Some(true));
    }
}
