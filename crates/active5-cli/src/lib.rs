//! Active 5 CLI command dispatcher for operators, scripts, and AI agents.

#![forbid(unsafe_code)]

use compatibility_engine::{evaluate_supply_compatibility, PrinterMediaEnvelope, SupplySpec};
use cost_engine::cost_per_good_item;
use label_document::LabelDocument;
use local_database::LocalDatabase;
use printer_abstraction::{
    FeedbackLevel, JobState, PrinterCapabilities, RfidCapabilities, ThermalMethod,
};
use printer_adapters::{LabelMediaSpec, PrinterAdapter, TsplAdapter, ZplAdapter};
use quality_analyzer::analyze_document;
use raster_engine::{render_document_base, simulate_dpi_comparison, BitOrder, Polarity};
use rfid_core::Sgtin96;
use serde_json::json;
use shared_models::{DpiProfile, Mm};
use usage_analytics::export_daily_usage_csv;

pub fn usage_text() -> &'static str {
    "Active 5 CLI (offline-first Auto-ID platform)
Usage:
  active5 validate --doc <path.json> [--dpi 203]
  active5 simulate-dpi --doc <path.json> [--dpis 203,300,600]
  active5 render --doc <path.json> [--dpi 203] [--lang zpl|tspl]
  active5 db migrate --db <path.sqlite>
  active5 analytics export --db <path.sqlite>
  active5 job cancel --db <path.sqlite> --job-id <id>
  active5 job reconcile --db <path.sqlite> --job-id <id> --state <confirmed|failed> --event-id <id> --date <YYYY-MM-DD>
  active5 rfid encode-sgtin96 --filter <0..7> --partition <0..6> --company <u64> --item <u64> --serial <u64>
  active5 rfid decode-sgtin96 --hex <24hex>
  active5 cost calc-label --cost <f64> --yield <f64>
  active5 compat check --max-width <mm> --max-od <mm> --width <mm> --od <mm> [--rfid] [--tested]
  active5 mcp"
}

fn flag_value<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
    args.windows(2)
        .find(|w| w[0] == flag)
        .map(|w| w[1].as_str())
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

pub fn execute_cli(args: &[String]) -> Result<String, String> {
    if args.is_empty() || args[0] == "--help" || args[0] == "-h" {
        return Ok(usage_text().to_string());
    }

    match args[0].as_str() {
        "validate" => {
            let doc_path = flag_value(args, "--doc").ok_or("missing --doc <path.json>")?;
            let dpi_val: u16 = flag_value(args, "--dpi")
                .unwrap_or("203")
                .parse()
                .map_err(|_| "invalid --dpi")?;
            let dpi = DpiProfile::from_nominal_dpi(dpi_val).ok_or("dpi must be > 0")?;
            let raw = std::fs::read_to_string(doc_path).map_err(|e| e.to_string())?;
            let doc: LabelDocument = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            let valid = doc.validate().map_err(|e| format!("{e:?}"));
            let issues = analyze_document(&doc, dpi);
            Ok(serde_json::to_string_pretty(&json!({
                "valid": valid.is_ok(),
                "validation_error": valid.err(),
                "issues": issues
            }))
            .unwrap_or_default())
        }
        "simulate-dpi" => {
            let doc_path = flag_value(args, "--doc").ok_or("missing --doc <path.json>")?;
            let dpis_str = flag_value(args, "--dpis").unwrap_or("203,300,600");
            let mut dpis = Vec::new();
            for part in dpis_str.split(',') {
                let n: u16 = part.trim().parse().map_err(|_| "invalid DPI list")?;
                dpis.push(n);
            }
            let raw = std::fs::read_to_string(doc_path).map_err(|e| e.to_string())?;
            let doc: LabelDocument = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            let sims = simulate_dpi_comparison(&doc, &dpis).map_err(|e| e.to_string())?;
            let out: Vec<_> = sims
                .into_iter()
                .map(|s| {
                    json!({
                        "dpi": s.dpi,
                        "width_dots": s.width_dots,
                        "height_dots": s.height_dots,
                        "stride_bytes": s.stride_bytes,
                        "total_bytes": s.total_bytes,
                        "deterministic_hash": format!("{:#018x}", s.deterministic_hash)
                    })
                })
                .collect();
            Ok(serde_json::to_string_pretty(&out).unwrap_or_default())
        }
        "render" => {
            let doc_path = flag_value(args, "--doc").ok_or("missing --doc <path.json>")?;
            let dpi_val: u16 = flag_value(args, "--dpi")
                .unwrap_or("203")
                .parse()
                .map_err(|_| "invalid --dpi")?;
            let lang = flag_value(args, "--lang").unwrap_or("zpl");
            let dpi = DpiProfile::from_nominal_dpi(dpi_val).ok_or("dpi must be > 0")?;
            let raw = std::fs::read_to_string(doc_path).map_err(|e| e.to_string())?;
            let doc: LabelDocument = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            let caps = PrinterCapabilities {
                feedback_level: FeedbackLevel::L0NoFeedback,
                dpi_profile: dpi,
                thermal_method: ThermalMethod::DirectThermal,
                supports_copy_command: false,
                supports_compression: false,
                supports_status_query: false,
                max_raster_bytes: None,
                max_prefill_labels: 1,
                rfid: RfidCapabilities::default(),
            };
            let media = LabelMediaSpec {
                width_mm: doc.page.width_mm,
                height_mm: doc.page.height_mm,
                gap_mm: doc.page.gap_mm,
            };
            let bytes = match lang {
                "zpl" => {
                    let r = render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsOne)
                        .map_err(|e| e.to_string())?;
                    ZplAdapter
                        .encode_raster_label(&r, media, &caps, 1)
                        .map_err(|e| e.to_string())?
                }
                "tspl" => {
                    let r =
                        render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsZero)
                            .map_err(|e| e.to_string())?;
                    TsplAdapter
                        .encode_raster_label(&r, media, &caps, 1)
                        .map_err(|e| e.to_string())?
                }
                _ => return Err("--lang must be 'zpl' or 'tspl'".to_string()),
            };
            Ok(json!({ "lang": lang, "bytes": bytes.len() }).to_string())
        }
        "db" if args.get(1).map(String::as_str) == Some("migrate") => {
            let db_path = flag_value(args, "--db").ok_or("missing --db <path>")?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            db.apply_migrations().map_err(|e| e.to_string())?;
            Ok(json!({ "status": "migrated", "db_path": db_path }).to_string())
        }
        "analytics" if args.get(1).map(String::as_str) == Some("export") => {
            let db_path = flag_value(args, "--db").ok_or("missing --db <path>")?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            export_daily_usage_csv(&db).map_err(|e| e.to_string())
        }
        "job" if args.get(1).map(String::as_str) == Some("cancel") => {
            let db_path = flag_value(args, "--db").ok_or("missing --db <path>")?;
            let job_id = flag_value(args, "--job-id").ok_or("missing --job-id")?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            db.cancel_job(job_id).map_err(|e| e.to_string())?;
            Ok(json!({ "job_id": job_id, "state": "cancelled" }).to_string())
        }
        "job" if args.get(1).map(String::as_str) == Some("reconcile") => {
            let db_path = flag_value(args, "--db").ok_or("missing --db <path>")?;
            let job_id = flag_value(args, "--job-id").ok_or("missing --job-id")?;
            let state_str = flag_value(args, "--state").ok_or("missing --state")?;
            let event_id = flag_value(args, "--event-id").ok_or("missing --event-id")?;
            let date = flag_value(args, "--date").ok_or("missing --date")?;
            let resolved = match state_str {
                "confirmed" => JobState::Confirmed,
                "failed" => JobState::Failed,
                _ => return Err("--state must be 'confirmed' or 'failed'".to_string()),
            };
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            db.reconcile_unknown_job(job_id, resolved, event_id, date)
                .map_err(|e| e.to_string())?;
            Ok(json!({ "job_id": job_id, "reconciled_to": state_str }).to_string())
        }
        "rfid" if args.get(1).map(String::as_str) == Some("encode-sgtin96") => {
            let filter: u8 = flag_value(args, "--filter")
                .ok_or("missing --filter")?
                .parse()
                .map_err(|_| "invalid --filter")?;
            let partition: u8 = flag_value(args, "--partition")
                .ok_or("missing --partition")?
                .parse()
                .map_err(|_| "invalid --partition")?;
            let company_prefix: u64 = flag_value(args, "--company")
                .ok_or("missing --company")?
                .parse()
                .map_err(|_| "invalid --company")?;
            let item_reference: u64 = flag_value(args, "--item")
                .ok_or("missing --item")?
                .parse()
                .map_err(|_| "invalid --item")?;
            let serial: u64 = flag_value(args, "--serial")
                .ok_or("missing --serial")?
                .parse()
                .map_err(|_| "invalid --serial")?;
            let hex = Sgtin96 {
                filter,
                partition,
                company_prefix,
                item_reference,
                serial,
            }
            .encode_hex()
            .map_err(|e| e.to_string())?;
            Ok(json!({ "epc_hex": hex }).to_string())
        }
        "rfid" if args.get(1).map(String::as_str) == Some("decode-sgtin96") => {
            let hex = flag_value(args, "--hex").ok_or("missing --hex")?;
            let decoded = Sgtin96::decode_hex(hex).map_err(|e| e.to_string())?;
            Ok(serde_json::to_string_pretty(&decoded).unwrap_or_default())
        }
        "cost" if args.get(1).map(String::as_str) == Some("calc-label") => {
            let cost: f64 = flag_value(args, "--cost")
                .ok_or("missing --cost")?
                .parse()
                .map_err(|_| "invalid --cost")?;
            let y: f64 = flag_value(args, "--yield")
                .ok_or("missing --yield")?
                .parse()
                .map_err(|_| "invalid --yield")?;
            let unit = cost_per_good_item(cost, y).map_err(|e| e.to_string())?;
            Ok(json!({ "expected_cost_per_good_item": unit, "yield": y }).to_string())
        }
        "compat" if args.get(1).map(String::as_str) == Some("check") => {
            let max_w: f64 = flag_value(args, "--max-width")
                .ok_or("missing --max-width")?
                .parse()
                .map_err(|_| "invalid --max-width")?;
            let max_od: f64 = flag_value(args, "--max-od")
                .ok_or("missing --max-od")?
                .parse()
                .map_err(|_| "invalid --max-od")?;
            let w: f64 = flag_value(args, "--width")
                .ok_or("missing --width")?
                .parse()
                .map_err(|_| "invalid --width")?;
            let od: f64 = flag_value(args, "--od")
                .ok_or("missing --od")?
                .parse()
                .map_err(|_| "invalid --od")?;
            let report = evaluate_supply_compatibility(
                &PrinterMediaEnvelope {
                    max_width_mm: Mm(max_w),
                    max_od_mm: Mm(max_od),
                    supports_direct_thermal: true,
                    supports_thermal_transfer: true,
                    supports_rfid_uhf: has_flag(args, "--rfid"),
                },
                &SupplySpec {
                    width_mm: Mm(w),
                    roll_od_mm: Mm(od),
                    required_method: ThermalMethod::ThermalTransfer,
                    has_rfid_inlay: has_flag(args, "--rfid"),
                    hardware_tested: has_flag(args, "--tested"),
                },
            );
            Ok(serde_json::to_string_pretty(&report).unwrap_or_default())
        }
        other => Err(format!("unknown command '{other}'. Run with --help.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn help_and_domain_subcommands_work() {
        let help = execute_cli(&[]).unwrap();
        assert!(help.contains("active5 mcp"));

        let epc = execute_cli(&args(&[
            "rfid",
            "encode-sgtin96",
            "--filter",
            "1",
            "--partition",
            "5",
            "--company",
            "614141",
            "--item",
            "812345",
            "--serial",
            "42",
        ]))
        .unwrap();
        assert!(epc.contains("epc_hex"));

        let cost = execute_cli(&args(&[
            "cost",
            "calc-label",
            "--cost",
            "0.8",
            "--yield",
            "0.8",
        ]))
        .unwrap();
        assert!(cost.contains("1.0"));

        let compat = execute_cli(&args(&[
            "compat",
            "check",
            "--max-width",
            "108",
            "--max-od",
            "127",
            "--width",
            "100",
            "--od",
            "110",
            "--rfid",
        ]))
        .unwrap();
        assert!(compat.contains("conditional"));
    }
}
