//! Capability-based ZPL and TSPL raster adapters.
//! Isolates printer command languages from the label document model.

#![forbid(unsafe_code)]

use printer_abstraction::PrinterCapabilities;
use raster_engine::{BitOrder, Polarity, RasterBuffer};
use shared_models::Mm;
use std::fmt::Write as _;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AdapterError {
    #[error("raster size {actual} bytes exceeds printer capability limit {limit} bytes")]
    RasterExceedsCapability { actual: usize, limit: usize },
    #[error("printer adapter requires bit order {expected:?}, got {actual:?}")]
    IncompatibleBitOrder {
        expected: BitOrder,
        actual: BitOrder,
    },
    #[error("printer adapter requires polarity {expected:?}, got {actual:?}")]
    IncompatiblePolarity {
        expected: Polarity,
        actual: Polarity,
    },
    #[error("copies > 1 requested but printer capability supports_copy_command is false")]
    CopyCommandUnsupported,
    #[error("copies must be at least 1")]
    ZeroCopies,
}

#[derive(Debug, Clone, Copy)]
pub struct LabelMediaSpec {
    pub width_mm: Mm,
    pub height_mm: Mm,
    pub gap_mm: Mm,
}

pub trait PrinterAdapter: Send + Sync {
    fn adapter_id(&self) -> &'static str;
    fn expected_bit_order(&self) -> BitOrder;
    fn expected_polarity(&self) -> Polarity;
    fn encode_raster_label(
        &self,
        raster: &RasterBuffer,
        media: LabelMediaSpec,
        caps: &PrinterCapabilities,
        copies: u16,
    ) -> Result<Vec<u8>, AdapterError>;
}

fn validate_common(
    adapter: &dyn PrinterAdapter,
    raster: &RasterBuffer,
    caps: &PrinterCapabilities,
    copies: u16,
) -> Result<(), AdapterError> {
    if copies == 0 {
        return Err(AdapterError::ZeroCopies);
    }
    if copies > 1 && !caps.supports_copy_command {
        return Err(AdapterError::CopyCommandUnsupported);
    }
    if raster.bit_order != adapter.expected_bit_order() {
        return Err(AdapterError::IncompatibleBitOrder {
            expected: adapter.expected_bit_order(),
            actual: raster.bit_order,
        });
    }
    if raster.polarity != adapter.expected_polarity() {
        return Err(AdapterError::IncompatiblePolarity {
            expected: adapter.expected_polarity(),
            actual: raster.polarity,
        });
    }
    if let Some(limit) = caps.max_raster_bytes {
        if raster.data.len() > limit {
            return Err(AdapterError::RasterExceedsCapability {
                actual: raster.data.len(),
                limit,
            });
        }
    }
    Ok(())
}

/// Groups consecutive identical raster labels into `(index_of_first, copies)` runs
/// ONLY when `caps.supports_copy_command` is true; otherwise returns 1-copy runs
/// preserving exact serialization and ordering.
pub fn group_consecutive_identical_labels(
    raster_hashes: &[u64],
    caps: &PrinterCapabilities,
) -> Vec<(usize, u16)> {
    if raster_hashes.is_empty() {
        return Vec::new();
    }
    if !caps.supports_copy_command {
        return (0..raster_hashes.len()).map(|i| (i, 1)).collect();
    }

    let mut runs = Vec::new();
    let mut run_start = 0usize;
    let mut run_count = 1u16;

    for (idx, &h) in raster_hashes.iter().enumerate().skip(1) {
        if h == raster_hashes[run_start] && run_count < u16::MAX {
            run_count += 1;
        } else {
            runs.push((run_start, run_count));
            run_start = idx;
            run_count = 1;
        }
    }
    runs.push((run_start, run_count));
    runs
}

/// ZPL II uncompressed ^GFA raster adapter (MsbFirst, BlackIsOne).
pub struct ZplAdapter;

impl PrinterAdapter for ZplAdapter {
    fn adapter_id(&self) -> &'static str {
        "zpl"
    }

    fn expected_bit_order(&self) -> BitOrder {
        BitOrder::MsbFirst
    }

    fn expected_polarity(&self) -> Polarity {
        Polarity::BlackIsOne
    }

    fn encode_raster_label(
        &self,
        raster: &RasterBuffer,
        _media: LabelMediaSpec,
        caps: &PrinterCapabilities,
        copies: u16,
    ) -> Result<Vec<u8>, AdapterError> {
        validate_common(self, raster, caps, copies)?;

        let total_bytes = raster.data.len();
        let mut out = String::with_capacity(128 + total_bytes * 2);
        let _ = writeln!(out, "^XA");
        let _ = writeln!(out, "^PW{}", raster.width_dots);
        let _ = writeln!(out, "^LL{}", raster.height_dots);
        let _ = write!(
            out,
            "^FO0,0^GFA,{total_bytes},{total_bytes},{},",
            raster.stride_bytes
        );
        for &b in &raster.data {
            let _ = write!(out, "{b:02X}");
        }
        let _ = writeln!(out, "^FS");
        if copies > 1 {
            let _ = writeln!(out, "^PQ{copies}");
        }
        let _ = writeln!(out, "^XZ");
        Ok(out.into_bytes())
    }
}

/// TSPL BITMAP raster adapter (MsbFirst, BlackIsZero per TSPL BITMAP mode 0).
pub struct TsplAdapter;

impl PrinterAdapter for TsplAdapter {
    fn adapter_id(&self) -> &'static str {
        "tspl"
    }

    fn expected_bit_order(&self) -> BitOrder {
        BitOrder::MsbFirst
    }

    fn expected_polarity(&self) -> Polarity {
        Polarity::BlackIsZero
    }

    fn encode_raster_label(
        &self,
        raster: &RasterBuffer,
        media: LabelMediaSpec,
        caps: &PrinterCapabilities,
        copies: u16,
    ) -> Result<Vec<u8>, AdapterError> {
        validate_common(self, raster, caps, copies)?;

        let header = format!(
            "SIZE {:.2} mm,{:.2} mm\r\nGAP {:.2} mm,0 mm\r\nCLS\r\nBITMAP 0,0,{},{},0,",
            media.width_mm.value(),
            media.height_mm.value(),
            media.gap_mm.value(),
            raster.stride_bytes,
            raster.height_dots
        );
        let footer = format!("\r\nPRINT {copies},1\r\n");

        let mut out = Vec::with_capacity(header.len() + raster.data.len() + footer.len());
        out.extend_from_slice(header.as_bytes());
        out.extend_from_slice(&raster.data);
        out.extend_from_slice(footer.as_bytes());
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use printer_abstraction::{FeedbackLevel, RfidCapabilities, ThermalMethod};
    use shared_models::DpiProfile;

    fn test_caps(supports_copy: bool, max_bytes: Option<usize>) -> PrinterCapabilities {
        PrinterCapabilities {
            feedback_level: FeedbackLevel::L0NoFeedback,
            dpi_profile: DpiProfile::from_nominal_dpi(203).unwrap(),
            thermal_method: ThermalMethod::DirectThermal,
            supports_copy_command: supports_copy,
            supports_compression: false,
            supports_status_query: false,
            max_raster_bytes: max_bytes,
            max_prefill_labels: 1,
            rfid: RfidCapabilities::default(),
        }
    }

    #[test]
    fn zpl_encodes_gfa_hex_and_rejects_oversized_raster() {
        let mut raster = RasterBuffer::new(8, 2, BitOrder::MsbFirst, Polarity::BlackIsOne).unwrap();
        raster.set_pixel(0, 0, true);
        let media = LabelMediaSpec {
            width_mm: Mm(10.0),
            height_mm: Mm(10.0),
            gap_mm: Mm(2.0),
        };

        let bytes = ZplAdapter
            .encode_raster_label(&raster, media, &test_caps(true, Some(1024)), 2)
            .unwrap();
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.contains("^GFA,2,2,1,8000^FS"));
        assert!(text.contains("^PQ2"));

        let err = ZplAdapter
            .encode_raster_label(&raster, media, &test_caps(true, Some(1)), 1)
            .unwrap_err();
        assert!(matches!(
            err,
            AdapterError::RasterExceedsCapability { actual: 2, limit: 1 }
        ));
    }

    #[test]
    fn tspl_encodes_binary_bitmap_and_guards_copy_command() {
        let mut raster = RasterBuffer::new(8, 1, BitOrder::MsbFirst, Polarity::BlackIsZero).unwrap();
        raster.set_pixel(0, 0, true); // 0x7F in BlackIsZero
        let media = LabelMediaSpec {
            width_mm: Mm(40.0),
            height_mm: Mm(30.0),
            gap_mm: Mm(2.0),
        };

        let bytes = TsplAdapter
            .encode_raster_label(&raster, media, &test_caps(false, None), 1)
            .unwrap();
        assert!(bytes.starts_with(b"SIZE 40.00 mm,30.00 mm\r\nGAP 2.00 mm,0 mm\r\nCLS\r\nBITMAP 0,0,1,1,0,"));
        assert!(bytes.ends_with(b"\r\nPRINT 1,1\r\n"));

        let err = TsplAdapter
            .encode_raster_label(&raster, media, &test_caps(false, None), 3)
            .unwrap_err();
        assert_eq!(err, AdapterError::CopyCommandUnsupported);
    }

    #[test]
    fn groups_consecutive_identical_labels_only_when_supported() {
        let hashes = [10u64, 10, 20, 10];
        let grouped = group_consecutive_identical_labels(&hashes, &test_caps(true, None));
        assert_eq!(grouped, vec![(0, 2), (2, 1), (3, 1)]);

        let ungrouped = group_consecutive_identical_labels(&hashes, &test_caps(false, None));
        assert_eq!(ungrouped, vec![(0, 1), (1, 1), (2, 1), (3, 1)]);
    }
}
