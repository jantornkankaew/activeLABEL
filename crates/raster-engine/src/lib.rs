//! Deterministic packed 1-bit raster engine (native + WASM compatible).
//! Uses explicit stride, bit order, and polarity; never mutates source mm geometry.

#![forbid(unsafe_code)]

use label_document::{ImageDitherMode, LabelDocument, LabelElement, ShapeKind};
use shared_models::DpiProfile;
use thiserror::Error;

/// Safety cap for a single canonical 1-bit raster buffer (32 MiB).
pub const MAX_RASTER_BUFFER_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BitOrder {
    /// Most significant bit (0x80) represents the leftmost pixel in each byte.
    MsbFirst,
    /// Least significant bit (0x01) represents the leftmost pixel in each byte.
    LsbFirst,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Polarity {
    /// 1 = black/heated dot, 0 = white/unheated dot.
    BlackIsOne,
    /// 0 = black/heated dot, 1 = white/unheated dot.
    BlackIsZero,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum RasterError {
    #[error("invalid raster dimensions: {0}x{1}")]
    InvalidDimensions(u32, u32),
    #[error("raster buffer size {0} bytes exceeds limit {1} bytes")]
    BufferTooLarge(usize, usize),
    #[error("document validation failed")]
    InvalidDocument,
    #[error("coordinate conversion overflow")]
    CoordinateOverflow,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RasterBuffer {
    pub width_dots: u32,
    pub height_dots: u32,
    pub stride_bytes: usize,
    pub bit_order: BitOrder,
    pub polarity: Polarity,
    pub data: Vec<u8>,
}

impl RasterBuffer {
    pub fn new(
        width_dots: u32,
        height_dots: u32,
        bit_order: BitOrder,
        polarity: Polarity,
    ) -> Result<Self, RasterError> {
        if width_dots == 0 || height_dots == 0 {
            return Err(RasterError::InvalidDimensions(width_dots, height_dots));
        }
        let stride_bytes = (width_dots as usize).div_ceil(8);
        let total_bytes = stride_bytes
            .checked_mul(height_dots as usize)
            .ok_or(RasterError::BufferTooLarge(usize::MAX, MAX_RASTER_BUFFER_BYTES))?;
        if total_bytes > MAX_RASTER_BUFFER_BYTES {
            return Err(RasterError::BufferTooLarge(
                total_bytes,
                MAX_RASTER_BUFFER_BYTES,
            ));
        }
        let fill = match polarity {
            Polarity::BlackIsOne => 0x00,
            Polarity::BlackIsZero => 0xFF,
        };
        Ok(Self {
            width_dots,
            height_dots,
            stride_bytes,
            bit_order,
            polarity,
            data: vec![fill; total_bytes],
        })
    }

    pub fn set_pixel(&mut self, x: u32, y: u32, black: bool) {
        if x >= self.width_dots || y >= self.height_dots {
            return;
        }
        let byte_idx = (y as usize) * self.stride_bytes + ((x as usize) / 8);
        let bit_in_byte = (x % 8) as u8;
        let mask = match self.bit_order {
            BitOrder::MsbFirst => 0x80u8 >> bit_in_byte,
            BitOrder::LsbFirst => 0x01u8 << bit_in_byte,
        };
        let set_one = match self.polarity {
            Polarity::BlackIsOne => black,
            Polarity::BlackIsZero => !black,
        };
        if set_one {
            self.data[byte_idx] |= mask;
        } else {
            self.data[byte_idx] &= !mask;
        }
    }

    pub fn get_pixel(&self, x: u32, y: u32) -> Option<bool> {
        if x >= self.width_dots || y >= self.height_dots {
            return None;
        }
        let byte_idx = (y as usize) * self.stride_bytes + ((x as usize) / 8);
        let bit_in_byte = (x % 8) as u8;
        let mask = match self.bit_order {
            BitOrder::MsbFirst => 0x80u8 >> bit_in_byte,
            BitOrder::LsbFirst => 0x01u8 << bit_in_byte,
        };
        let is_one = (self.data[byte_idx] & mask) != 0;
        Some(match self.polarity {
            Polarity::BlackIsOne => is_one,
            Polarity::BlackIsZero => !is_one,
        })
    }

    pub fn fill_rect_dots(&mut self, x: u32, y: u32, w: u32, h: u32, black: bool) {
        let x_end = x.saturating_add(w).min(self.width_dots);
        let y_end = y.saturating_add(h).min(self.height_dots);
        for py in y..y_end {
            for px in x..x_end {
                self.set_pixel(px, py, black);
            }
        }
    }

    pub fn stroke_rect_dots(&mut self, x: u32, y: u32, w: u32, h: u32, stroke: u32, black: bool) {
        if stroke == 0 || w == 0 || h == 0 {
            return;
        }
        let s = stroke.min(w).min(h);
        self.fill_rect_dots(x, y, w, s, black);
        self.fill_rect_dots(x, y + h - s, w, s, black);
        self.fill_rect_dots(x, y, s, h, black);
        self.fill_rect_dots(x + w - s, y, s, h, black);
    }

    /// Deterministic FNV-1a 64-bit digest over dimensions and packed bytes for golden fixtures.
    pub fn deterministic_hash(&self) -> u64 {
        let mut hash: u64 = 0xcbf29ce484222325;
        let prime: u64 = 0x100000001b3;
        for b in self
            .width_dots
            .to_le_bytes()
            .into_iter()
            .chain(self.height_dots.to_le_bytes())
            .chain(self.data.iter().copied())
        {
            hash ^= u64::from(b);
            hash = hash.wrapping_mul(prime);
        }
        hash
    }
}

/// Renders structural geometry of a `LabelDocument` into a canonical 1-bit `RasterBuffer`.
/// Non-printing RFID overlays are skipped; text/barcode/image engines plug into this canvas.
pub fn render_document_base(
    doc: &LabelDocument,
    dpi: DpiProfile,
    bit_order: BitOrder,
    polarity: Polarity,
) -> Result<RasterBuffer, RasterError> {
    doc.validate().map_err(|_| RasterError::InvalidDocument)?;
    let width_dots = dpi
        .mm_to_dots_x(doc.page.width_mm)
        .ok_or(RasterError::CoordinateOverflow)?
        .0;
    let height_dots = dpi
        .mm_to_dots_y(doc.page.height_mm)
        .ok_or(RasterError::CoordinateOverflow)?
        .0;

    let mut buf = RasterBuffer::new(width_dots, height_dots, bit_order, polarity)?;

    for el in &doc.elements {
        match el {
            LabelElement::Shape {
                kind: ShapeKind::Rectangle,
                x_mm,
                y_mm,
                width_mm,
                height_mm,
                stroke_mm,
                filled,
                ..
            } => {
                let x = dpi.mm_to_dots_x(*x_mm).ok_or(RasterError::CoordinateOverflow)?.0;
                let y = dpi.mm_to_dots_y(*y_mm).ok_or(RasterError::CoordinateOverflow)?.0;
                let w = dpi.mm_to_dots_x(*width_mm).ok_or(RasterError::CoordinateOverflow)?.0;
                let h = dpi.mm_to_dots_y(*height_mm).ok_or(RasterError::CoordinateOverflow)?.0;
                let stroke = dpi
                    .mm_to_dots_x(*stroke_mm)
                    .ok_or(RasterError::CoordinateOverflow)?
                    .0
                    .max(1);
                if *filled {
                    buf.fill_rect_dots(x, y, w, h, true);
                } else {
                    buf.stroke_rect_dots(x, y, w, h, stroke, true);
                }
            }
            LabelElement::RfidInlay {
                non_printing_overlay: true,
                ..
            } => {
                // Intentionally never rendered onto the printable 1-bit raster.
            }
            _ => {}
        }
    }

    Ok(buf)
}

/// Converts an 8-bit grayscale image (`0 = black`, `255 = white`) into a packed 1-bit `RasterBuffer`
/// using explicit threshold or error-diffusion dithering. Never used for barcode modules.
pub fn dither_grayscale_image(
    gray: &[u8],
    width_dots: u32,
    height_dots: u32,
    mode: ImageDitherMode,
    bit_order: BitOrder,
    polarity: Polarity,
) -> Result<RasterBuffer, RasterError> {
    let expected_len = (width_dots as usize)
        .checked_mul(height_dots as usize)
        .ok_or(RasterError::CoordinateOverflow)?;
    if gray.len() != expected_len || width_dots == 0 || height_dots == 0 {
        return Err(RasterError::InvalidDimensions(width_dots, height_dots));
    }

    let mut out = RasterBuffer::new(width_dots, height_dots, bit_order, polarity)?;
    if mode == ImageDitherMode::Threshold {
        for y in 0..height_dots {
            for x in 0..width_dots {
                let lum = gray[(y as usize) * (width_dots as usize) + (x as usize)];
                out.set_pixel(x, y, lum < 128);
            }
        }
        return Ok(out);
    }

    let w = width_dots as usize;
    let h = height_dots as usize;
    let mut work: Vec<f32> = gray.iter().map(|&v| f32::from(v)).collect();

    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            let old = work[idx];
            let black = old < 128.0;
            let new_val = if black { 0.0 } else { 255.0 };
            let err = old - new_val;
            out.set_pixel(x as u32, y as u32, black);

            let mut add = |nx: usize, ny: usize, factor: f32| {
                if nx < w && ny < h {
                    work[ny * w + nx] = (work[ny * w + nx] + err * factor).clamp(0.0, 255.0);
                }
            };

            match mode {
                ImageDitherMode::FloydSteinberg => {
                    add(x + 1, y, 7.0 / 16.0);
                    if x > 0 {
                        add(x - 1, y + 1, 3.0 / 16.0);
                    }
                    add(x, y + 1, 5.0 / 16.0);
                    add(x + 1, y + 1, 1.0 / 16.0);
                }
                ImageDitherMode::Atkinson => {
                    let f = 1.0 / 8.0;
                    add(x + 1, y, f);
                    add(x + 2, y, f);
                    if x > 0 {
                        add(x - 1, y + 1, f);
                    }
                    add(x, y + 1, f);
                    add(x + 1, y + 1, f);
                    add(x, y + 2, f);
                }
                ImageDitherMode::Threshold => {}
            }
        }
    }

    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DpiSimulationResult {
    pub dpi: u16,
    pub width_dots: u32,
    pub height_dots: u32,
    pub stride_bytes: usize,
    pub total_bytes: usize,
    pub deterministic_hash: u64,
}

/// Simulates rendering the exact same `LabelDocument` across multiple DPIs (e.g. 203, 300, 600)
/// without mutating source mm geometry.
pub fn simulate_dpi_comparison(
    doc: &LabelDocument,
    dpis: &[u16],
) -> Result<Vec<DpiSimulationResult>, RasterError> {
    let mut results = Vec::with_capacity(dpis.len());
    for &dpi in dpis {
        let profile =
            DpiProfile::from_nominal_dpi(dpi).ok_or(RasterError::InvalidDimensions(0, 0))?;
        let raster = render_document_base(doc, profile, BitOrder::MsbFirst, Polarity::BlackIsOne)?;
        results.push(DpiSimulationResult {
            dpi,
            width_dots: raster.width_dots,
            height_dots: raster.height_dots,
            stride_bytes: raster.stride_bytes,
            total_bytes: raster.data.len(),
            deterministic_hash: raster.deterministic_hash(),
        });
    }
    Ok(results)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CroppedRaster {
    pub offset_x_dots: u32,
    pub offset_y_dots: u32,
    pub buffer: RasterBuffer,
}

/// Safely crops a `RasterBuffer` to the tightest bounding box containing black pixels,
/// preserving exact pixel parity and returning `(offset_x_dots, offset_y_dots)`.
/// Returns `None` if the raster has zero black pixels.
pub fn crop_to_non_empty_bounds(raster: &RasterBuffer) -> Result<Option<CroppedRaster>, RasterError> {
    let mut min_x = u32::MAX;
    let mut min_y = u32::MAX;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    let mut any_black = false;

    for y in 0..raster.height_dots {
        for x in 0..raster.width_dots {
            if raster.get_pixel(x, y) == Some(true) {
                any_black = true;
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
            }
        }
    }

    if !any_black {
        return Ok(None);
    }

    let w = max_x - min_x + 1;
    let h = max_y - min_y + 1;
    let mut cropped = RasterBuffer::new(w, h, raster.bit_order, raster.polarity)?;
    for y in 0..h {
        for x in 0..w {
            if raster.get_pixel(min_x + x, min_y + y) == Some(true) {
                cropped.set_pixel(x, y, true);
            }
        }
    }

    Ok(Some(CroppedRaster {
        offset_x_dots: min_x,
        offset_y_dots: min_y,
        buffer: cropped,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use label_document::{PageSetup, RfidScheme, CURRENT_DOCUMENT_SCHEMA};
    use shared_models::Mm;

    #[test]
    fn bit_order_and_polarity_pack_correctly() {
        let mut msb = RasterBuffer::new(16, 1, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        msb.set_pixel(0, 0, true);
        msb.set_pixel(7, 0, true);
        assert_eq!(msb.data, vec![0b1000_0001, 0b0000_0000]);
        assert_eq!(msb.get_pixel(0, 0), Some(true));
        assert_eq!(msb.get_pixel(1, 0), Some(false));

        let mut lsb = RasterBuffer::new(8, 1, BitOrder::LsbFirst, Polarity::BlackIsZero).unwrap();
        lsb.set_pixel(0, 0, true);
        assert_eq!(lsb.data, vec![0b1111_1110]);
        assert_eq!(lsb.get_pixel(0, 0), Some(true));
        assert_eq!(lsb.get_pixel(1, 0), Some(false));
    }

    #[test]
    fn renders_deterministic_golden_raster_and_skips_rfid_overlay() {
        let doc = LabelDocument {
            schema_version: CURRENT_DOCUMENT_SCHEMA,
            id: "golden-1".to_string(),
            name: "Golden Box".to_string(),
            page: PageSetup {
                width_mm: Mm(10.0),
                height_mm: Mm(10.0),
                gap_mm: Mm(2.0),
                margin_left_mm: Mm(0.0),
                margin_top_mm: Mm(0.0),
                across: 1,
                rotation_deg: 0,
            },
            elements: vec![
                LabelElement::Shape {
                    id: "rect-1".to_string(),
                    kind: ShapeKind::Rectangle,
                    x_mm: Mm(1.0),
                    y_mm: Mm(1.0),
                    width_mm: Mm(5.0),
                    height_mm: Mm(5.0),
                    stroke_mm: Mm(0.5),
                    filled: false,
                },
                LabelElement::RfidInlay {
                    id: "rfid-1".to_string(),
                    x_mm: Mm(2.0),
                    y_mm: Mm(2.0),
                    width_mm: Mm(6.0),
                    height_mm: Mm(2.0),
                    scheme: RfidScheme::Sgtin96,
                    epc_or_payload: "3034".to_string(),
                    binding: None,
                    non_printing_overlay: true,
                },
            ],
        };

        let dpi = DpiProfile::from_nominal_dpi(203).unwrap();
        let r1 = render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        let r2 = render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        assert_eq!(r1.deterministic_hash(), r2.deterministic_hash());
        assert_eq!(r1.width_dots, 80);
        assert_eq!(r1.height_dots, 80);
        assert_eq!(r1.get_pixel(8, 8), Some(true));
        assert_eq!(r1.get_pixel(24, 24), Some(false));
    }

    #[test]
    fn dithers_grayscale_images_deterministically() {
        let gray = vec![0u8, 64, 192, 255];
        let t = dither_grayscale_image(
            &gray,
            2,
            2,
            ImageDitherMode::Threshold,
            BitOrder::MsbFirst,
            Polarity::BlackIsOne,
        )
        .unwrap();
        assert_eq!(t.get_pixel(0, 0), Some(true));
        assert_eq!(t.get_pixel(1, 0), Some(true));
        assert_eq!(t.get_pixel(0, 1), Some(false));
        assert_eq!(t.get_pixel(1, 1), Some(false));

        let fs = dither_grayscale_image(
            &gray,
            2,
            2,
            ImageDitherMode::FloydSteinberg,
            BitOrder::MsbFirst,
            Polarity::BlackIsOne,
        )
        .unwrap();
        assert_eq!(fs.width_dots, 2);
        assert_eq!(fs.height_dots, 2);
    }

    #[test]
    fn simulates_multi_dpi_and_crops_safely() {
        let doc = LabelDocument {
            schema_version: CURRENT_DOCUMENT_SCHEMA,
            id: "dpi-cmp".to_string(),
            name: "DPI Test".to_string(),
            page: PageSetup {
                width_mm: Mm(25.4),
                height_mm: Mm(25.4),
                gap_mm: Mm(2.0),
                margin_left_mm: Mm(0.0),
                margin_top_mm: Mm(0.0),
                across: 1,
                rotation_deg: 0,
            },
            elements: vec![LabelElement::Shape {
                id: "r1".to_string(),
                kind: ShapeKind::Rectangle,
                x_mm: Mm(2.0),
                y_mm: Mm(2.0),
                width_mm: Mm(5.0),
                height_mm: Mm(5.0),
                stroke_mm: Mm(0.5),
                filled: true,
            }],
        };

        let sims = simulate_dpi_comparison(&doc, &[203, 300, 600]).unwrap();
        assert_eq!(sims.len(), 3);
        assert_eq!(sims[0].width_dots, 203);
        assert_eq!(sims[1].width_dots, 300);
        assert_eq!(sims[2].width_dots, 600);

        let mut buf = RasterBuffer::new(32, 32, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        buf.fill_rect_dots(10, 12, 4, 3, true);
        let cropped = crop_to_non_empty_bounds(&buf).unwrap().unwrap();
        assert_eq!(cropped.offset_x_dots, 10);
        assert_eq!(cropped.offset_y_dots, 12);
        assert_eq!(cropped.buffer.width_dots, 4);
        assert_eq!(cropped.buffer.height_dots, 3);
    }
}
