//! Portable font asset registry and Thai/multilingual grapheme-cluster
//! segmentation. Never relies on resident printer fonts.

#![forbid(unsafe_code)]

use shared_models::{Mm, MM_PER_INCH};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FontAssetMeta {
    pub family: String,
    pub license: String,
    pub supports_thai: bool,
    pub bytes_len: usize,
}

#[derive(Debug, Default)]
pub struct FontRegistry {
    assets: HashMap<String, FontAssetMeta>,
}

impl FontRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, meta: FontAssetMeta) {
        self.assets.insert(meta.family.to_ascii_lowercase(), meta);
    }

    /// Resolves a requested font family, returning a warning message if missing.
    pub fn resolve(&self, family: &str) -> Result<&FontAssetMeta, String> {
        self.assets
            .get(&family.to_ascii_lowercase())
            .ok_or_else(|| format!("missing portable font asset '{family}'; fallback required"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextCluster {
    pub text: String,
}

/// Returns true for Thai combining marks (above/below vowels, tone marks, signs)
/// that must remain attached to their preceding base character.
fn is_thai_combining_mark(ch: char) -> bool {
    let cp = ch as u32;
    matches!(cp, 0x0E31 | 0x0E34..=0x0E3A | 0x0E47..=0x0E4E)
}

/// Segments text into clusters without splitting Thai combining marks from base consonants.
pub fn segment_clusters(input: &str) -> Vec<TextCluster> {
    let mut clusters: Vec<TextCluster> = Vec::new();
    for ch in input.chars() {
        if is_thai_combining_mark(ch) {
            if let Some(last) = clusters.last_mut() {
                last.text.push(ch);
                continue;
            }
        }
        clusters.push(TextCluster {
            text: ch.to_string(),
        });
    }
    clusters
}

/// Estimates physical text box width in mm from cluster count and point size.
pub fn estimate_text_width_mm(input: &str, font_size_pt: f64) -> Option<Mm> {
    if !font_size_pt.is_finite() || font_size_pt <= 0.0 {
        return None;
    }
    let clusters = segment_clusters(input);
    let em_mm = (font_size_pt / 72.0) * MM_PER_INCH;
    Mm::new((clusters.len() as f64) * em_mm * 0.55)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thai_combining_marks_stay_with_base_consonant() {
        // "กิ๊บ" = ก + ิ + ๊ + บ => 2 visual clusters ("กิ๊", "บ")
        let clusters = segment_clusters("กิ๊บ");
        assert_eq!(clusters.len(), 2);
        assert_eq!(clusters[0].text, "กิ๊");
        assert_eq!(clusters[1].text, "บ");
    }

    #[test]
    fn font_registry_warns_on_missing_portable_asset() {
        let mut reg = FontRegistry::new();
        reg.register(FontAssetMeta {
            family: "Noto Sans Thai".to_string(),
            license: "OFL-1.1".to_string(),
            supports_thai: true,
            bytes_len: 120_000,
        });

        assert!(reg.resolve("Noto Sans Thai").is_ok());
        assert!(reg.resolve("ResidentPrinterFontA").is_err());
    }

    #[test]
    fn estimates_physical_mm_width_from_clusters() {
        let w = estimate_text_width_mm("กิ๊บ", 12.0).unwrap();
        assert!(w.is_positive());
    }
}
