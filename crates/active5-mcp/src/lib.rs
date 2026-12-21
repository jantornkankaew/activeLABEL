//! Model Context Protocol (MCP) JSON-RPC 2.0 stdio server for Active 5.
//! Exposes 13 structured tools across validation, raster/ZPL/TSPL, RFID,
//! offline analytics, cost/TCO, compatibility, inventory, and consent-aware RFQ.

#![forbid(unsafe_code)]

use compatibility_engine::{evaluate_supply_compatibility, PrinterMediaEnvelope, SupplySpec};
use cost_engine::{calculate_tco, cost_per_good_item, payback_months, TcoInputs};
use inventory_engine::StockStatus;
use label_document::LabelDocument;
use local_database::LocalDatabase;
use printer_abstraction::{
    FeedbackLevel, JobState, PrinterCapabilities, RfidCapabilities, ThermalMethod,
};
use printer_adapters::{LabelMediaSpec, PrinterAdapter, TsplAdapter, ZplAdapter};
use quality_analyzer::analyze_document;
use raster_engine::{render_document_base, simulate_dpi_comparison, BitOrder, Polarity};
use rfid_core::Sgtin96;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use shared_models::DpiProfile;
use std::io::{BufRead, Write};
use sync_engine::{enqueue_reviewed_rfq, RfqDraft};
use usage_analytics::export_daily_usage_csv;

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    #[allow(dead_code)]
    jsonrpc: Option<String>,
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct JsonRpcResponse {
    jsonrpc: &'static str,
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<JsonRpcError>,
}

#[derive(Debug, Serialize)]
struct JsonRpcError {
    code: i32,
    message: String,
}

pub fn list_tools_payload() -> Value {
    json!({
        "tools": [
            {
                "name": "validate_label_document",
                "description": "Validate a versioned LabelDocument JSON and run quality-analyzer checks at target DPI.",
                "inputSchema": {
                    "type": "object",
                    "required": ["document", "dpi"],
                    "properties": {
                        "document": { "type": "object" },
                        "dpi": { "type": "integer", "minimum": 1 }
                    }
                }
            },
            {
                "name": "simulate_dpi_comparison",
                "description": "Simulate rendering a LabelDocument across multiple DPIs (e.g. [203, 300, 600]) without mutating source mm geometry.",
                "inputSchema": {
                    "type": "object",
                    "required": ["document", "dpis"],
                    "properties": {
                        "document": { "type": "object" },
                        "dpis": { "type": "array", "items": { "type": "integer" } }
                    }
                }
            },
            {
                "name": "render_zpl_or_tspl",
                "description": "Render a LabelDocument to canonical 1-bit raster and encode ZPL or TSPL commands.",
                "inputSchema": {
                    "type": "object",
                    "required": ["document", "dpi", "adapter"],
                    "properties": {
                        "document": { "type": "object" },
                        "dpi": { "type": "integer" },
                        "adapter": { "type": "string", "enum": ["zpl", "tspl"] }
                    }
                }
            },
            {
                "name": "export_usage_csv",
                "description": "Export offline daily_usage analytics from the local SQLite database as CSV.",
                "inputSchema": {
                    "type": "object",
                    "required": ["db_path"],
                    "properties": { "db_path": { "type": "string" } }
                }
            },
            {
                "name": "cancel_print_job",
                "description": "Cancel a non-terminal print job in the local SQLite database.",
                "inputSchema": {
                    "type": "object",
                    "required": ["db_path", "job_id"],
                    "properties": { "db_path": { "type": "string" }, "job_id": { "type": "string" } }
                }
            },
            {
                "name": "reconcile_unknown_job",
                "description": "Explicitly reconcile a print job in 'unknown' state to 'confirmed' or 'failed' with an audit event.",
                "inputSchema": {
                    "type": "object",
                    "required": ["db_path", "job_id", "resolved_state", "event_id", "reporting_date"],
                    "properties": {
                        "db_path": { "type": "string" },
                        "job_id": { "type": "string" },
                        "resolved_state": { "type": "string", "enum": ["confirmed", "failed"] },
                        "event_id": { "type": "string" },
                        "reporting_date": { "type": "string" }
                    }
                }
            },
            {
                "name": "encode_sgtin96",
                "description": "Encode GS1 SGTIN-96 fields into a 24-character uppercase hex EPC.",
                "inputSchema": {
                    "type": "object",
                    "required": ["filter", "partition", "company_prefix", "item_reference", "serial"],
                    "properties": {
                        "filter": { "type": "integer" },
                        "partition": { "type": "integer" },
                        "company_prefix": { "type": "integer" },
                        "item_reference": { "type": "integer" },
                        "serial": { "type": "integer" }
                    }
                }
            },
            {
                "name": "decode_sgtin96",
                "description": "Decode a 24-character hex SGTIN-96 EPC into its GS1 fields.",
                "inputSchema": {
                    "type": "object",
                    "required": ["epc_hex"],
                    "properties": { "epc_hex": { "type": "string" } }
                }
            },
            {
                "name": "calculate_unit_cost",
                "description": "Compute expected variable cost per good label/tag (c/y).",
                "inputSchema": {
                    "type": "object",
                    "required": ["variable_cost_per_attempt", "yield_rate"],
                    "properties": {
                        "variable_cost_per_attempt": { "type": "number" },
                        "yield_rate": { "type": "number" }
                    }
                }
            },
            {
                "name": "compare_tco_roi",
                "description": "Compute cash-based TCO (without double-counting depreciation) and ROI payback months.",
                "inputSchema": {
                    "type": "object",
                    "required": ["tco_inputs", "monthly_savings"],
                    "properties": {
                        "tco_inputs": { "type": "object" },
                        "monthly_savings": { "type": "number" }
                    }
                }
            },
            {
                "name": "check_media_compatibility",
                "description": "Evaluate label/ribbon/RFID supply compatibility against a printer envelope.",
                "inputSchema": {
                    "type": "object",
                    "required": ["printer", "supply"],
                    "properties": {
                        "printer": { "type": "object" },
                        "supply": { "type": "object" }
                    }
                }
            },
            {
                "name": "get_reorder_alerts",
                "description": "Evaluate inventory position, reorder point, and recommended order quantities.",
                "inputSchema": {
                    "type": "object",
                    "required": ["items"],
                    "properties": { "items": { "type": "array" } }
                }
            },
            {
                "name": "draft_rfq_payload",
                "description": "Queue a customer-reviewed RFQ payload into local sync_outbox (rejects unreviewed RFQs).",
                "inputSchema": {
                    "type": "object",
                    "required": ["db_path", "outbox_id", "draft"],
                    "properties": {
                        "db_path": { "type": "string" },
                        "outbox_id": { "type": "string" },
                        "draft": { "type": "object" }
                    }
                }
            }
        ]
    })
}

fn text_result(val: Value) -> Value {
    json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string_pretty(&val).unwrap_or_default()
        }]
    })
}

pub fn call_tool(name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "validate_label_document" => {
            let doc: LabelDocument = serde_json::from_value(
                args.get("document")
                    .cloned()
                    .ok_or_else(|| "missing 'document'".to_string())?,
            )
            .map_err(|e| format!("invalid document JSON: {e}"))?;
            let dpi_num = args
                .get("dpi")
                .and_then(|v| v.as_u64())
                .and_then(|n| u16::try_from(n).ok())
                .ok_or_else(|| "invalid 'dpi'".to_string())?;
            let dpi = DpiProfile::from_nominal_dpi(dpi_num)
                .ok_or_else(|| "dpi must be > 0".to_string())?;

            let validation = doc.validate().map_err(|e| format!("{e:?}"));
            let issues = analyze_document(&doc, dpi);
            Ok(text_result(json!({
                "valid": validation.is_ok(),
                "validation_error": validation.err(),
                "issues": issues
            })))
        }
        "simulate_dpi_comparison" => {
            let doc: LabelDocument = serde_json::from_value(
                args.get("document")
                    .cloned()
                    .ok_or_else(|| "missing 'document'".to_string())?,
            )
            .map_err(|e| format!("invalid document JSON: {e}"))?;
            let dpis: Vec<u16> = args
                .get("dpis")
                .and_then(|v| v.as_array())
                .ok_or_else(|| "missing 'dpis' array".to_string())?
                .iter()
                .filter_map(|v| v.as_u64().and_then(|n| u16::try_from(n).ok()))
                .collect();
            let sims = simulate_dpi_comparison(&doc, &dpis).map_err(|e| e.to_string())?;
            let out: Vec<Value> = sims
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
            Ok(text_result(Value::Array(out)))
        }
        "render_zpl_or_tspl" => {
            let doc: LabelDocument = serde_json::from_value(
                args.get("document")
                    .cloned()
                    .ok_or_else(|| "missing 'document'".to_string())?,
            )
            .map_err(|e| format!("invalid document JSON: {e}"))?;
            let dpi_num = args
                .get("dpi")
                .and_then(|v| v.as_u64())
                .and_then(|n| u16::try_from(n).ok())
                .ok_or_else(|| "invalid 'dpi'".to_string())?;
            let dpi = DpiProfile::from_nominal_dpi(dpi_num).ok_or("dpi must be > 0")?;
            let adapter_name = args
                .get("adapter")
                .and_then(|v| v.as_str())
                .ok_or("missing 'adapter'")?;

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

            let (polarity, bytes) = match adapter_name {
                "zpl" => {
                    let raster =
                        render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsOne)
                            .map_err(|e| e.to_string())?;
                    let b = ZplAdapter
                        .encode_raster_label(&raster, media, &caps, 1)
                        .map_err(|e| e.to_string())?;
                    ("BlackIsOne", b)
                }
                "tspl" => {
                    let raster =
                        render_document_base(&doc, dpi, BitOrder::MsbFirst, Polarity::BlackIsZero)
                            .map_err(|e| e.to_string())?;
                    let b = TsplAdapter
                        .encode_raster_label(&raster, media, &caps, 1)
                        .map_err(|e| e.to_string())?;
                    ("BlackIsZero", b)
                }
                _ => return Err("adapter must be 'zpl' or 'tspl'".to_string()),
            };

            Ok(text_result(json!({
                "adapter": adapter_name,
                "polarity": polarity,
                "payload_bytes": bytes.len(),
                "preview_ascii": String::from_utf8_lossy(&bytes[..bytes.len().min(256)])
            })))
        }
        "export_usage_csv" => {
            let db_path = args
                .get("db_path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'db_path'".to_string())?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            let csv = export_daily_usage_csv(&db).map_err(|e| e.to_string())?;
            Ok(json!({ "content": [{ "type": "text", "text": csv }] }))
        }
        "cancel_print_job" => {
            let db_path = args
                .get("db_path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'db_path'".to_string())?;
            let job_id = args
                .get("job_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'job_id'".to_string())?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            db.cancel_job(job_id).map_err(|e| e.to_string())?;
            Ok(json!({
                "content": [{ "type": "text", "text": format!("Job {job_id} cancelled") }]
            }))
        }
        "reconcile_unknown_job" => {
            let db_path = args
                .get("db_path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'db_path'".to_string())?;
            let job_id = args
                .get("job_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'job_id'".to_string())?;
            let state_str = args
                .get("resolved_state")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'resolved_state'".to_string())?;
            let resolved_state = match state_str {
                "confirmed" => JobState::Confirmed,
                "failed" => JobState::Failed,
                _ => return Err("resolved_state must be 'confirmed' or 'failed'".to_string()),
            };
            let event_id = args
                .get("event_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'event_id'".to_string())?;
            let reporting_date = args
                .get("reporting_date")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "missing 'reporting_date'".to_string())?;

            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            db.reconcile_unknown_job(job_id, resolved_state, event_id, reporting_date)
                .map_err(|e| e.to_string())?;
            Ok(json!({
                "content": [{ "type": "text", "text": format!("Job {job_id} reconciled to {state_str}") }]
            }))
        }
        "encode_sgtin96" => {
            let sgtin: Sgtin96 =
                serde_json::from_value(args.clone()).map_err(|e| e.to_string())?;
            let hex = sgtin.encode_hex().map_err(|e| e.to_string())?;
            Ok(text_result(json!({ "epc_hex": hex })))
        }
        "decode_sgtin96" => {
            let hex = args
                .get("epc_hex")
                .and_then(|v| v.as_str())
                .ok_or("missing 'epc_hex'")?;
            let decoded = Sgtin96::decode_hex(hex).map_err(|e| e.to_string())?;
            Ok(text_result(json!(decoded)))
        }
        "calculate_unit_cost" => {
            let c = args
                .get("variable_cost_per_attempt")
                .and_then(|v| v.as_f64())
                .ok_or("missing 'variable_cost_per_attempt'")?;
            let y = args
                .get("yield_rate")
                .and_then(|v| v.as_f64())
                .ok_or("missing 'yield_rate'")?;
            let unit_cost = cost_per_good_item(c, y).map_err(|e| e.to_string())?;
            Ok(text_result(json!({
                "expected_cost_per_good_item": unit_cost,
                "yield_rate": y
            })))
        }
        "compare_tco_roi" => {
            let tco_inputs: TcoInputs = serde_json::from_value(
                args.get("tco_inputs")
                    .cloned()
                    .ok_or("missing 'tco_inputs'")?,
            )
            .map_err(|e| e.to_string())?;
            let monthly_savings = args
                .get("monthly_savings")
                .and_then(|v| v.as_f64())
                .ok_or("missing 'monthly_savings'")?;
            let tco = calculate_tco(&tco_inputs).map_err(|e| e.to_string())?;
            let payback = payback_months(tco_inputs.capex, monthly_savings);
            Ok(text_result(json!({
                "total_tco": tco,
                "months": tco_inputs.months,
                "payback_months": payback
            })))
        }
        "check_media_compatibility" => {
            let printer: PrinterMediaEnvelope = serde_json::from_value(
                args.get("printer").cloned().ok_or("missing 'printer'")?,
            )
            .map_err(|e| e.to_string())?;
            let supply: SupplySpec =
                serde_json::from_value(args.get("supply").cloned().ok_or("missing 'supply'")?)
                    .map_err(|e| e.to_string())?;
            let report = evaluate_supply_compatibility(&printer, &supply);
            Ok(text_result(json!(report)))
        }
        "get_reorder_alerts" => {
            let items: Vec<StockStatus> = serde_json::from_value(
                args.get("items").cloned().ok_or("missing 'items'")?,
            )
            .map_err(|e| e.to_string())?;
            let alerts: Vec<Value> = items
                .iter()
                .map(|s| {
                    json!({
                        "sku": s.sku,
                        "inventory_position": s.inventory_position(),
                        "reorder_point": s.reorder_point(),
                        "needs_reorder": s.needs_reorder(),
                        "recommended_order_qty": s.recommended_order_qty()
                    })
                })
                .collect();
            Ok(text_result(Value::Array(alerts)))
        }
        "draft_rfq_payload" => {
            let db_path = args
                .get("db_path")
                .and_then(|v| v.as_str())
                .ok_or("missing 'db_path'")?;
            let outbox_id = args
                .get("outbox_id")
                .and_then(|v| v.as_str())
                .ok_or("missing 'outbox_id'")?;
            let draft: RfqDraft = serde_json::from_value(
                args.get("draft").cloned().ok_or("missing 'draft'")?,
            )
            .map_err(|e| e.to_string())?;
            let db = LocalDatabase::open_path(db_path).map_err(|e| e.to_string())?;
            enqueue_reviewed_rfq(&db, outbox_id, &draft).map_err(|e| e.to_string())?;
            Ok(text_result(json!({ "status": "queued_for_sync", "outbox_id": outbox_id })))
        }
        _ => Err(format!("unknown tool: {name}")),
    }
}

/// Processes a single JSON-RPC line and returns an optional response (None for notifications).
pub fn handle_jsonrpc_line(line: &str) -> Option<String> {
    let req: JsonRpcRequest = match serde_json::from_str(line) {
        Ok(r) => r,
        Err(e) => {
            let resp = JsonRpcResponse {
                jsonrpc: "2.0",
                id: Value::Null,
                result: None,
                error: Some(JsonRpcError {
                    code: -32700,
                    message: format!("parse error: {e}"),
                }),
            };
            return serde_json::to_string(&resp).ok();
        }
    };

    let id = req.id?;

    let resp = match req.method.as_str() {
        "initialize" => JsonRpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "active5-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            })),
            error: None,
        },
        "tools/list" => JsonRpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(list_tools_payload()),
            error: None,
        },
        "tools/call" => {
            let name = req
                .params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            let args = req.params.get("arguments").cloned().unwrap_or(Value::Null);
            match call_tool(name, &args) {
                Ok(res) => JsonRpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(res),
                    error: None,
                },
                Err(msg) => JsonRpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(json!({
                        "isError": true,
                        "content": [{ "type": "text", "text": msg }]
                    })),
                    error: None,
                },
            }
        }
        other => JsonRpcResponse {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(JsonRpcError {
                code: -32601,
                message: format!("method not found: {other}"),
            }),
        },
    };

    serde_json::to_string(&resp).ok()
}

/// Runs the MCP stdio server loop until EOF.
pub fn run_stdio_server<R: BufRead, W: Write>(reader: R, mut writer: W) -> std::io::Result<()> {
    for line_res in reader.lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(resp) = handle_jsonrpc_line(trimmed) {
            writeln!(writer, "{resp}")?;
            writer.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn mcp_stdio_initialize_list_13_tools_and_call_domain_tools() {
        let input = concat!(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#, "\n",
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, "\n",
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}"#, "\n",
            r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"encode_sgtin96","arguments":{"filter":1,"partition":5,"company_prefix":614141,"item_reference":812345,"serial":42}}}"#, "\n",
            r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"calculate_unit_cost","arguments":{"variable_cost_per_attempt":0.8,"yield_rate":0.8}}}"#, "\n"
        );
        let mut out = Vec::new();
        run_stdio_server(Cursor::new(input.as_bytes()), &mut out).unwrap();
        let text = String::from_utf8(out).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 4);

        let r2: Value = serde_json::from_str(lines[1]).unwrap();
        assert_eq!(r2["result"]["tools"].as_array().unwrap().len(), 13);

        let r3: Value = serde_json::from_str(lines[2]).unwrap();
        assert!(r3["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("epc_hex"));

        let r4: Value = serde_json::from_str(lines[3]).unwrap();
        assert!(r4["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("1.0"));
    }
}
