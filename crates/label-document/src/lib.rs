//! Printer-independent, versioned label document model in physical mm units.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use shared_models::{Mm, SchemaVersion};

pub const CURRENT_DOCUMENT_SCHEMA: SchemaVersion = SchemaVersion::new(1, 0);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocumentError {
    EmptyId,
    UnsupportedSchema(SchemaVersion),
    InvalidPageDimensions,
    InvalidMarginOrGap,
    InvalidAcrossCount,
    UnsupportedRotation(u16),
    InvalidElementDimension(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BarcodeSymbology {
    Code128,
    Ean13,
    Gs1128,
    QrCode,
    DataMatrix,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ImageDitherMode {
    Threshold,
    FloydSteinberg,
    Atkinson,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShapeKind {
    Rectangle,
    Ellipse,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RfidScheme {
    RawHex,
    RawAscii,
    Sgtin96,
    Sgtin198,
    Sscc96,
    Grai96,
    Giai96,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VariableBinding {
    pub key: String,
    pub default_value: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageSetup {
    pub width_mm: Mm,
    pub height_mm: Mm,
    pub gap_mm: Mm,
    pub margin_left_mm: Mm,
    pub margin_top_mm: Mm,
    pub across: u16,
    pub rotation_deg: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum LabelElement {
    Text {
        id: String,
        x_mm: Mm,
        y_mm: Mm,
        width_mm: Mm,
        height_mm: Mm,
        font_family: String,
        font_size_pt: f64,
        bold: bool,
        italic: bool,
        align: TextAlign,
        content: String,
        binding: Option<VariableBinding>,
    },
    Barcode {
        id: String,
        x_mm: Mm,
        y_mm: Mm,
        narrow_bar_mm: Mm,
        height_mm: Mm,
        symbology: BarcodeSymbology,
        human_readable: bool,
        payload: String,
        binding: Option<VariableBinding>,
    },
    Image {
        id: String,
        x_mm: Mm,
        y_mm: Mm,
        width_mm: Mm,
        height_mm: Mm,
        dither: ImageDitherMode,
        asset_ref: String,
    },
    Line {
        id: String,
        x1_mm: Mm,
        y1_mm: Mm,
        x2_mm: Mm,
        y2_mm: Mm,
        thickness_mm: Mm,
    },
    Shape {
        id: String,
        kind: ShapeKind,
        x_mm: Mm,
        y_mm: Mm,
        width_mm: Mm,
        height_mm: Mm,
        stroke_mm: Mm,
        filled: bool,
    },
    Table {
        id: String,
        x_mm: Mm,
        y_mm: Mm,
        width_mm: Mm,
        height_mm: Mm,
        rows: u16,
        cols: u16,
        stroke_mm: Mm,
    },
    RfidInlay {
        id: String,
        x_mm: Mm,
        y_mm: Mm,
        width_mm: Mm,
        height_mm: Mm,
        scheme: RfidScheme,
        epc_or_payload: String,
        binding: Option<VariableBinding>,
        non_printing_overlay: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LabelDocument {
    pub schema_version: SchemaVersion,
    pub id: String,
    pub name: String,
    pub page: PageSetup,
    pub elements: Vec<LabelElement>,
}

impl LabelDocument {
    pub fn validate(&self) -> Result<(), DocumentError> {
        if self.schema_version.major != CURRENT_DOCUMENT_SCHEMA.major {
            return Err(DocumentError::UnsupportedSchema(self.schema_version));
        }
        if self.id.trim().is_empty() {
            return Err(DocumentError::EmptyId);
        }
        if !self.page.width_mm.is_positive() || !self.page.height_mm.is_positive() {
            return Err(DocumentError::InvalidPageDimensions);
        }
        if !self.page.gap_mm.is_non_negative()
            || !self.page.margin_left_mm.is_non_negative()
            || !self.page.margin_top_mm.is_non_negative()
        {
            return Err(DocumentError::InvalidMarginOrGap);
        }
        if self.page.across == 0 {
            return Err(DocumentError::InvalidAcrossCount);
        }
        if !matches!(self.page.rotation_deg, 0 | 90 | 180 | 270) {
            return Err(DocumentError::UnsupportedRotation(self.page.rotation_deg));
        }

        for el in &self.elements {
            match el {
                LabelElement::Text {
                    id,
                    width_mm,
                    height_mm,
                    font_size_pt,
                    ..
                } => {
                    if !width_mm.is_positive()
                        || !height_mm.is_positive()
                        || !font_size_pt.is_finite()
                        || *font_size_pt <= 0.0
                    {
                        return Err(DocumentError::InvalidElementDimension(id.clone()));
                    }
                }
                LabelElement::Barcode {
                    id,
                    narrow_bar_mm,
                    height_mm,
                    ..
                } => {
                    if !narrow_bar_mm.is_positive() || !height_mm.is_positive() {
                        return Err(DocumentError::InvalidElementDimension(id.clone()));
                    }
                }
                LabelElement::Image {
                    id,
                    width_mm,
                    height_mm,
                    ..
                }
                | LabelElement::Shape {
                    id,
                    width_mm,
                    height_mm,
                    ..
                }
                | LabelElement::RfidInlay {
                    id,
                    width_mm,
                    height_mm,
                    ..
                } => {
                    if !width_mm.is_positive() || !height_mm.is_positive() {
                        return Err(DocumentError::InvalidElementDimension(id.clone()));
                    }
                }
                LabelElement::Line {
                    id, thickness_mm, ..
                } => {
                    if !thickness_mm.is_positive() {
                        return Err(DocumentError::InvalidElementDimension(id.clone()));
                    }
                }
                LabelElement::Table {
                    id,
                    width_mm,
                    height_mm,
                    rows,
                    cols,
                    ..
                } => {
                    if !width_mm.is_positive()
                        || !height_mm.is_positive()
                        || *rows == 0
                        || *cols == 0
                    {
                        return Err(DocumentError::InvalidElementDimension(id.clone()));
                    }
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_doc() -> LabelDocument {
        LabelDocument {
            schema_version: CURRENT_DOCUMENT_SCHEMA,
            id: "tpl-001".to_string(),
            name: "Shipping 100x50".to_string(),
            page: PageSetup {
                width_mm: Mm(100.0),
                height_mm: Mm(50.0),
                gap_mm: Mm(3.0),
                margin_left_mm: Mm(0.0),
                margin_top_mm: Mm(0.0),
                across: 1,
                rotation_deg: 0,
            },
            elements: vec![
                LabelElement::Text {
                    id: "txt-1".to_string(),
                    x_mm: Mm(5.0),
                    y_mm: Mm(5.0),
                    width_mm: Mm(60.0),
                    height_mm: Mm(10.0),
                    font_family: "Noto Sans Thai".to_string(),
                    font_size_pt: 12.0,
                    bold: true,
                    italic: false,
                    align: TextAlign::Left,
                    content: "สินค้าทดสอบ".to_string(),
                    binding: Some(VariableBinding {
                        key: "product_name".to_string(),
                        default_value: "สินค้าทดสอบ".to_string(),
                    }),
                },
                LabelElement::Barcode {
                    id: "bc-1".to_string(),
                    x_mm: Mm(5.0),
                    y_mm: Mm(18.0),
                    narrow_bar_mm: Mm(0.25),
                    height_mm: Mm(15.0),
                    symbology: BarcodeSymbology::Code128,
                    human_readable: true,
                    payload: "A5-0001".to_string(),
                    binding: None,
                },
                LabelElement::RfidInlay {
                    id: "rfid-1".to_string(),
                    x_mm: Mm(10.0),
                    y_mm: Mm(10.0),
                    width_mm: Mm(70.0),
                    height_mm: Mm(18.0),
                    scheme: RfidScheme::Sgtin96,
                    epc_or_payload: "3034257BF400B78000000001".to_string(),
                    binding: None,
                    non_printing_overlay: true,
                },
            ],
        }
    }

    #[test]
    fn valid_document_passes_validation_and_json_round_trip() {
        let doc = sample_doc();
        assert_eq!(doc.validate(), Ok(()));

        let json = serde_json::to_string_pretty(&doc).expect("serialize");
        let parsed: LabelDocument = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(doc, parsed);
    }

    #[test]
    fn invalid_rotation_and_zero_dimensions_fail() {
        let mut doc = sample_doc();
        doc.page.rotation_deg = 45;
        assert_eq!(doc.validate(), Err(DocumentError::UnsupportedRotation(45)));

        doc.page.rotation_deg = 0;
        doc.page.width_mm = Mm(0.0);
        assert_eq!(doc.validate(), Err(DocumentError::InvalidPageDimensions));
    }

    #[test]
    fn unsupported_major_schema_fails() {
        let mut doc = sample_doc();
        doc.schema_version = SchemaVersion::new(2, 0);
        assert_eq!(
            doc.validate(),
            Err(DocumentError::UnsupportedSchema(SchemaVersion::new(2, 0)))
        );
    }
}
