//! Actionable label quality diagnostics: thin lines, small glyphs,
//! sub-dot barcode narrow bars, and canvas clipping checks.

#![forbid(unsafe_code)]

use label_document::{LabelDocument, LabelElement};
use serde::{Deserialize, Serialize};
use shared_models::{DpiProfile, MM_PER_INCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QualityIssue {
    pub element_id: String,
    pub severity: Severity,
    pub code: String,
    pub message: String,
}

pub fn analyze_document(doc: &LabelDocument, dpi: DpiProfile) -> Vec<QualityIssue> {
    let mut issues = Vec::new();
    let page_w = doc.page.width_mm.value();
    let page_h = doc.page.height_mm.value();

    for el in &doc.elements {
        match el {
            LabelElement::Text {
                id,
                x_mm,
                y_mm,
                width_mm,
                height_mm,
                font_size_pt,
                ..
            } => {
                let cap_height_dots = (*font_size_pt / 72.0) * MM_PER_INCH * dpi.dots_per_mm_y;
                if cap_height_dots < 12.0 {
                    issues.push(QualityIssue {
                        element_id: id.clone(),
                        severity: Severity::Warning,
                        code: "SMALL_TEXT".to_string(),
                        message: format!(
                            "Font size {font_size_pt}pt renders at ~{cap_height_dots:.1} dots height; may lose legibility"
                        ),
                    });
                }
                if x_mm.value() + width_mm.value() > page_w
                    || y_mm.value() + height_mm.value() > page_h
                {
                    issues.push(QualityIssue {
                        element_id: id.clone(),
                        severity: Severity::Warning,
                        code: "CLIPPED_OBJECT".to_string(),
                        message: "Text bounding box extends beyond page dimensions".to_string(),
                    });
                }
            }
            LabelElement::Barcode {
                id,
                narrow_bar_mm,
                ..
            } => {
                let narrow_dots = narrow_bar_mm.value() * dpi.dots_per_mm_x;
                if narrow_dots < 1.0 {
                    issues.push(QualityIssue {
                        element_id: id.clone(),
                        severity: Severity::Error,
                        code: "BARCODE_SUB_DOT".to_string(),
                        message: format!(
                            "Narrow bar {:.3} mm is {narrow_dots:.2} dots (< 1 dot) at target DPI",
                            narrow_bar_mm.value()
                        ),
                    });
                }
            }
            LabelElement::Line {
                id, thickness_mm, ..
            } => {
                let dots = thickness_mm.value() * dpi.dots_per_mm_y;
                if dots < 1.0 {
                    issues.push(QualityIssue {
                        element_id: id.clone(),
                        severity: Severity::Warning,
                        code: "THIN_LINE".to_string(),
                        message: format!(
                            "Line thickness {:.3} mm is < 1 dot ({dots:.2} dots)",
                            thickness_mm.value()
                        ),
                    });
                }
            }
            _ => {}
        }
    }

    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use label_document::{BarcodeSymbology, PageSetup, TextAlign, CURRENT_DOCUMENT_SCHEMA};
    use shared_models::Mm;

    #[test]
    fn detects_sub_dot_barcode_small_text_and_clipping() {
        let doc = LabelDocument {
            schema_version: CURRENT_DOCUMENT_SCHEMA,
            id: "qa-1".to_string(),
            name: "QA Test".to_string(),
            page: PageSetup {
                width_mm: Mm(50.0),
                height_mm: Mm(30.0),
                gap_mm: Mm(2.0),
                margin_left_mm: Mm(0.0),
                margin_top_mm: Mm(0.0),
                across: 1,
                rotation_deg: 0,
            },
            elements: vec![
                LabelElement::Text {
                    id: "txt-small".to_string(),
                    x_mm: Mm(40.0),
                    y_mm: Mm(2.0),
                    width_mm: Mm(20.0),
                    height_mm: Mm(5.0),
                    font_family: "Noto Sans".to_string(),
                    font_size_pt: 4.0,
                    bold: false,
                    italic: false,
                    align: TextAlign::Left,
                    content: "tiny".to_string(),
                    binding: None,
                },
                LabelElement::Barcode {
                    id: "bc-subdot".to_string(),
                    x_mm: Mm(2.0),
                    y_mm: Mm(10.0),
                    narrow_bar_mm: Mm(0.05),
                    height_mm: Mm(10.0),
                    symbology: BarcodeSymbology::Code128,
                    human_readable: false,
                    payload: "123".to_string(),
                    binding: None,
                },
            ],
        };

        let issues = analyze_document(&doc, DpiProfile::from_nominal_dpi(203).unwrap());
        assert!(issues.iter().any(|i| i.code == "SMALL_TEXT"));
        assert!(issues.iter().any(|i| i.code == "CLIPPED_OBJECT"));
        assert!(issues
            .iter()
            .any(|i| i.code == "BARCODE_SUB_DOT" && i.severity == Severity::Error));
    }
}
