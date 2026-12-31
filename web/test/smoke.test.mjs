import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import zlib from "node:zlib";
import {
  buildThermalJob,
  crc16Ccitt,
  crop1BitBoundingBox,
  encodeTsplBitmap,
  encodeZplGfaZ64,
  packGrayscaleTo1Bit,
} from "../scripts/thermal-raster.mjs";
import {
  buildOfflineDemoProposal,
  extractJsonFromLlmText,
  isGeminiCliEndpoint,
  normalizeChatEndpoint
} from "../scripts/printer-bridge.mjs";
import {
  createEmptyHabitProfile,
  deriveLearnedInsights,
  recordHabitEvent
} from "../src/editor/habitEngine.ts";
import { resolveDataBinding } from "../src/editor/dataBinding.ts";
import { parseDelimitedText, parseJsonRecords } from "../src/editor/dataSourceManager.ts";
import { analyzePrintQuality, buildBarcodeDpiFitPlan } from "../src/editor/printQualityAnalyzer.ts";
import { INDUSTRY_TEMPLATES } from "../src/editor/industryTemplates.ts";
import { sanitizeLabelFileName } from "../src/editor/localFolder.ts";
import {
  computeMultiAcrossOffsetsMm,
  createDefaultDocument,
  DesignerStore,
  exportDocumentJson,
  formatCounter,
  importDocumentJson,
  mmToDots,
  parseCsvRows,
  resolveElementValue,
  validateGs1Ai
} from "../src/designer.js";

test("mmToDots converts 25.4 mm at 203 DPI to 203 dots", () => {
  assert.equal(mmToDots(25.4, 203), 203);
  assert.equal(mmToDots(25.4, 300), 300);
  assert.throws(() => mmToDots(-1, 203), RangeError);
});

test("default document uses mm units and non-printing RFID overlay", () => {
  const doc = createDefaultDocument();
  assert.equal(doc.schema_version.major, 1);
  assert.equal(doc.page.width_mm, 100);
  assert.equal(doc.page.height_mm, 50);
  const rfid = doc.elements.find((e) => e.type === "rfid_inlay");
  assert.equal(rfid?.non_printing_overlay, true);
});

test("DesignerStore supports deterministic undo and redo", () => {
  const store = new DesignerStore(createDefaultDocument());
  assert.equal(store.canUndo(), false);
  const next = structuredClone(store.present);
  next.page.width_mm = 80;
  store.commit(next);
  assert.equal(store.present.page.width_mm, 80);
  store.undo();
  assert.equal(store.present.page.width_mm, 100);
  store.redo();
  assert.equal(store.present.page.width_mm, 80);
});

test("CSV parsing and variable binding do not mutate source template", () => {
  const doc = createDefaultDocument();
  const rows = parseCsvRows("product_name,sku\nThai Label,SKU-99");
  assert.equal(rows.length, 1);
  const txt = doc.elements.find((e) => e.id === "txt-1");
  assert.equal(resolveElementValue(txt, rows[0]), "Thai Label");
  assert.equal(txt.content, "Universal Product Label");
});

test("GS1 AI validation and JSON template round-trip", () => {
  assert.equal(validateGs1Ai("(01)01234567890128(10)LOT1").valid, true);
  assert.equal(validateGs1Ai("(01)123").valid, false);
  const doc = createDefaultDocument();
  const roundTrip = importDocumentJson(exportDocumentJson(doc));
  assert.deepEqual(roundTrip, doc);
});

test("offline PWA manifest and service worker files exist", () => {
  assert.equal(existsSync(new URL("../manifest.webmanifest", import.meta.url)), true);
  assert.equal(existsSync(new URL("../sw.js", import.meta.url)), true);
  assert.equal(existsSync(new URL("../index.html", import.meta.url)), true);
});

test("counter serialization and multi-across mm offsets", () => {
  assert.equal(formatCounter("SN-", 10, 2, 3, 5), "SN-00016");
  const offsets = computeMultiAcrossOffsetsMm({
    width_mm: 30,
    gap_mm: 2,
    margin_left_mm: 1,
    across: 3
  });
  assert.deepEqual(offsets, [1, 33, 65]);
});

test("habitEngine learns topPrinter, preferredCopies, and print_heavy mode locally", () => {
  let profile = createEmptyHabitProfile();
  profile = recordHabitEvent(profile, {
    kind: "print",
    docId: "doc-1",
    title: "Retail Price 50×25",
    width: 50,
    height: 25,
    copies: 50,
    printer: "Zebra ZD421 (203 DPI · ZPL II)",
    now: 1000
  });
  profile = recordHabitEvent(profile, {
    kind: "print",
    docId: "doc-1",
    title: "Retail Price 50×25",
    width: 50,
    height: 25,
    copies: 50,
    printer: "Zebra ZD421 (203 DPI · ZPL II)",
    now: 2000
  });
  const insights = deriveLearnedInsights(profile);
  assert.equal(insights.preferredCopies, 50);
  assert.equal(insights.topPrinter, "Zebra ZD421 (203 DPI · ZPL II)");
  assert.equal(insights.dominantMode, "print_heavy");
  assert.equal(insights.fastestSummary.includes("50×"), true);
});

test("dataBinding resolves datasource, datetime, serialize (prefix/suffix/format), and function", () => {
  const mockDoc = {
    schemaVersion: 1,
    id: "doc-test",
    revision: 1,
    title: "Test",
    width: 60,
    height: 40,
    objects: [],
    variables: [{ name: "SKU", label: "SKU", value: "sku-900", prompt: true }],
    settings: { unit: "mm", dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 }
  };

  // Serialize decimal with prefix/suffix & step
  const serialOut = resolveDataBinding(
    {
      sourceType: "serialize",
      serialFormat: "decimal",
      serialStart: 10,
      serialStep: 5,
      serialDigits: 4,
      prefix: "SN-",
      suffix: "-TH"
    },
    { doc: mockDoc, recordIndex: 2 }
  );
  assert.equal(serialOut, "SN-0020-TH");

  // Serialize hex
  const hexOut = resolveDataBinding(
    { sourceType: "serialize", serialFormat: "hex", serialStart: 255, serialDigits: 4, prefix: "0x" },
    { doc: mockDoc, recordIndex: 0 }
  );
  assert.equal(hexOut, "0x00FF");

  // DateTime with offsetDays + custom format tokens
  const dtOut = resolveDataBinding(
    { sourceType: "datetime", dateFormat: "YYYY-MM-DD", offsetDays: 2, prefix: "EXP:" },
    { doc: mockDoc, now: new Date("2026-12-10T00:00:00Z") }
  );
  assert.equal(dtOut, "EXP:2026-12-12");

  const dtCustom = resolveDataBinding(
    { sourceType: "datetime", dateFormat: "DD-MMM-YYYY", offsetDays: 0, prefix: "MFG " },
    { doc: mockDoc, now: new Date(2026, 11, 11, 13, 14, 0) }
  );
  assert.equal(dtCustom, "MFG 11-Dec-2026");

  const dtJulian = resolveDataBinding(
    { sourceType: "datetime", dateFormat: "YYDDD", offsetDays: 0 },
    { doc: mockDoc, now: new Date(2026, 0, 5, 9, 0, 0) }
  );
  assert.equal(dtJulian, "26005");

  // DataSource from row or variable
  const dsOut = resolveDataBinding(
    { sourceType: "datasource", fieldName: "SKU", prefix: "[" , suffix: "]" },
    { doc: mockDoc, row: { SKU: "CSV-123" } }
  );
  assert.equal(dsOut, "[CSV-123]");

  // Function upper + EAN-13 check digit
  const fnUpper = resolveDataBinding(
    { sourceType: "function", functionExpr: "upper", functionInput: "{{SKU}}", prefix: "ID:" },
    { doc: mockDoc }
  );
  assert.equal(fnUpper, "ID:SKU-900");

  const fnEan = resolveDataBinding(
    { sourceType: "function", functionExpr: "ean_checkdigit", functionInput: "885000000001" },
    { doc: mockDoc }
  );
  assert.equal(fnEan, "8850000000010");
});

test("dataSourceManager parses CSV/JSON and resolves connected doc.dataSources rows", () => {
  const csv = parseDelimitedText('sku,product_name\nSKU-1,"Matcha, 250g"\nSKU-2,Coffee');
  assert.deepEqual(csv.columns, ["sku", "product_name"]);
  assert.equal(csv.rows[0].product_name, "Matcha, 250g");

  const json = parseJsonRecords('[{"id":"A1","qty":5},{"id":"A2","qty":10}]');
  assert.deepEqual(json.columns, ["id", "qty"]);
  assert.equal(json.rows[1].qty, "10");

  const docWithDs = {
    schemaVersion: 1,
    id: "doc-ds",
    revision: 1,
    title: "DS Test",
    width: 60,
    height: 40,
    objects: [],
    dataSources: [
      {
        id: "ds-1",
        name: "Products DB",
        kind: "sqlite_db",
        columns: csv.columns,
        rows: csv.rows,
        updatedAt: 1000
      }
    ],
    settings: { unit: "mm", dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 }
  };

  assert.equal(
    resolveDataBinding(
      { sourceType: "datasource", dataSourceId: "ds-1", fieldName: "sku", prefix: "#" },
      { doc: docWithDs, recordIndex: 1 }
    ),
    "#SKU-2"
  );
});

test("printer-bridge AI helpers normalize endpoints, parse LLM JSON, and build demo proposals", () => {
  assert.equal(
    normalizeChatEndpoint("http://localhost:11434/v1"),
    "http://localhost:11434/v1/chat/completions"
  );
  assert.equal(
    normalizeChatEndpoint("https://api.openai.com/v1/chat/completions/"),
    "https://api.openai.com/v1/chat/completions"
  );
  assert.equal(isGeminiCliEndpoint("gemini-cli://local"), true);
  assert.equal(isGeminiCliEndpoint("https://api.openai.com/v1"), false);

  const parsed = extractJsonFromLlmText('```json\n{"message":"ok","commands":[{"op":"resize","width":60,"height":40}]}\n```');
  assert.equal(parsed.message, "ok");
  assert.equal(parsed.commands[0].op, "resize");

  const demo = buildOfflineDemoProposal(
    "เปลี่ยนขนาด 60x40",
    { revision: 1, width: 50, height: 30, objects: [] },
    null
  );
  assert.equal(demo.source, "offlinedemo");
  assert.equal(demo.previewDoc.width, 60);
  assert.equal(demo.previewDoc.height, 40);
  assert.deepEqual(demo.diff.resized, [60, 40]);
});

test("thermal-raster packs 1-bit, crops losslessly, and compresses ZPL Z64 / TSPL binary", () => {
  const widthDots = 1181; // 100mm @ 300 DPI
  const heightDots = 1772; // 150mm @ 300 DPI
  const gray = new Uint8Array(widthDots * heightDots).fill(255);

  // Draw a sharp 1D barcode block in the middle of the label
  for (let y = 600; y < 920; y += 1) {
    for (let x = 200; x < 980; x += 1) {
      if ((x % 14) < 6 || (x % 29) < 4) {
        gray[y * widthDots + x] = 0;
      }
    }
  }

  const packed = packGrayscaleTo1Bit(gray, widthDots, heightDots);
  assert.equal(packed.strideBytes, Math.ceil(widthDots / 8));
  assert.ok(packed.data.length < gray.length / 7, "1-bit must be ~8x smaller than 8-bit grayscale");

  const cropped = crop1BitBoundingBox(packed);
  assert.equal(cropped.empty, false);
  assert.equal(cropped.y, 600);
  assert.equal(cropped.heightDots, 320);
  assert.ok(cropped.data.length < packed.data.length / 4, "tight crop must drop blank white margins");

  // ZPL :Z64: lossless round-trip check
  const zpl = encodeZplGfaZ64(cropped, { widthDots, heightDots, darkness: 12, speed: 4, copies: 2 });
  const zplText = zpl.buffer.toString("ascii");
  const match = zplText.match(/:Z64:([A-Za-z0-9+/=]+):([0-9A-F]{4})\^FS/);
  assert.ok(match, "ZPL output must contain valid :Z64: payload");
  assert.equal(crc16Ccitt(Buffer.from(match[1], "ascii")), match[2], "CRC-16 must match base64 payload");
  const inflated = zlib.inflateSync(Buffer.from(match[1], "base64"));
  assert.deepEqual(new Uint8Array(inflated), cropped.data, "ZPL :Z64: must round-trip byte-for-byte");

  // TSPL binary BITMAP check (BlackIsZero inversion)
  const tspl = encodeTsplBitmap(cropped, { widthMm: 100, heightMm: 150, gapMm: 3, darkness: 10, speed: 4, copies: 2 });
  const marker = Buffer.from(`BITMAP ${cropped.x},${cropped.y},${cropped.strideBytes},${cropped.heightDots},0,`, "ascii");
  const idx = tspl.buffer.indexOf(marker);
  assert.ok(idx > 0, "TSPL output must contain BITMAP header");
  const binStart = idx + marker.length;
  const binSlice = tspl.buffer.subarray(binStart, binStart + cropped.data.length);
  for (let i = 0; i < cropped.data.length; i += 1) {
    assert.equal(binSlice[i], cropped.data[i] ^ 0xff);
  }

  // buildThermalJob accepts compact packed1BitBase64 directly
  const jobZpl = buildThermalJob({
    document: { width: 100, height: 150, title: "Shipping" },
    language: "zpl",
    copies: 1,
    darkness: 12,
    speed: 4,
    packed1BitBase64: Buffer.from(packed.data).toString("base64"),
    bitmapWidth: widthDots,
    bitmapHeight: heightDots,
  });
  assert.equal(jobZpl.stats.compression, "z64");
  assert.ok(jobZpl.stats.encodedBytes < gray.length / 100, "ZPL :Z64: should compress realistic barcode label >100x vs grayscale");
  console.log(
    `[benchmark 100x150mm@300DPI] grayscale=${gray.length}B -> 1bit=${packed.data.length}B -> crop=${cropped.data.length}B -> zplZ64=${jobZpl.stats.encodedBytes}B -> tsplBin=${tspl.buffer.length}B`
  );
});

test("analyzePrintQuality flags small Thai/Latin text, sub-dot barcodes, QR, and clipping", () => {
  const baseDoc = {
    id: "qa-web",
    title: "Small Tag",
    revision: 1,
    width: 30,
    height: 18,
    settings: { unit: "mm", dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
    objects: [
      { id: "t1", name: "Thai Note", kind: "text", x: 1, y: 1, width: 20, height: 3, content: "สินค้าทดสอบ", fontSize: 1.5, bold: false },
      { id: "t2", name: "Tiny EN", kind: "text", x: 1, y: 5, width: 10, height: 2, content: "ABC", fontSize: 1, bold: false },
      { id: "b1", name: "Dense Barcode", kind: "barcode", x: 1, y: 8, width: 18, height: 5, content: "123456789012345", symbology: "code128", fontSize: 2, bold: false },
      { id: "q1", name: "Tiny QR", kind: "barcode", x: 22, y: 1, width: 10, height: 10, content: "https://example.com/item/12345", symbology: "qrcode", fontSize: 2, bold: false },
    ],
  };

  const r203 = analyzePrintQuality(baseDoc, 203);
  assert.equal(r203.ok, false);
  const codes = new Set(r203.issues.map((i) => i.code));
  assert.ok(codes.has("SMALL_THAI_TEXT"), "should warn small Thai text at 203 DPI");
  assert.ok(codes.has("SMALL_TEXT"), "should warn small Latin text at 203 DPI");
  assert.ok(codes.has("BARCODE_SUB_DOT"), "should flag sub-dot barcode at 203 DPI");
  assert.ok(codes.has("BARCODE_SHORT_HEIGHT"), "should warn short 1D barcode height");
  assert.ok(codes.has("CLIPPED_OBJECT"), "should warn QR overflowing label width");

  // Clean design passes at 300 DPI
  const cleanDoc = {
    ...baseDoc,
    width: 60,
    height: 40,
    settings: { ...baseDoc.settings, dpi: 300 },
    objects: [
      { id: "ok1", name: "Title", kind: "text", x: 4, y: 4, width: 40, height: 5, content: "สินค้าทดสอบ", fontSize: 3, bold: true },
      { id: "ok2", name: "Barcode", kind: "barcode", x: 4, y: 14, width: 46, height: 14, content: "SKU-10042", symbology: "code128", fontSize: 3, bold: false },
    ],
  };
  const r300 = analyzePrintQuality(cleanDoc, 300);
  assert.equal(r300.ok, true, `expected clean design to pass, got: ${JSON.stringify(r300.issues)}`);

  // Overlapping text on barcode must raise BARCODE_OVERLAP error
  const overlapDoc = {
    ...cleanDoc,
    objects: [
      { id: "bc", name: "Main Barcode", kind: "barcode", x: 4, y: 8, width: 46, height: 14, content: "APP-L-902", symbology: "code128", fontSize: 3, bold: false },
      { id: "sn", name: "Serial Text", kind: "text", x: 4, y: 18, width: 14, height: 5, content: "0019", fontSize: 3, bold: false },
    ],
  };
  const rOverlap = analyzePrintQuality(overlapDoc, 203);
  assert.equal(rOverlap.ok, false);
  assert.ok(
    rOverlap.issues.some((i) => i.code === "BARCODE_OVERLAP" && i.severity === "error" && i.elementId === "sn"),
    "should flag text overlapping barcode as error"
  );

  // Non-integer bar width (30mm for 134 modules @ 203 DPI -> 1.79 dots/mod) must warn NON_INTEGER_BARCODE_DOT
  const wobblyDoc = {
    ...cleanDoc,
    width: 40,
    height: 22,
    settings: { ...cleanDoc.settings, dpi: 203 },
    objects: [
      { id: "wb", name: "Apparel Barcode", kind: "barcode", x: 5, y: 5, width: 30, height: 10, content: "APP-L-902", symbology: "code128", fontSize: 3, bold: false },
    ],
  };
  const rWobbly = analyzePrintQuality(wobblyDoc, 203);
  const wobblyIssue = rWobbly.issues.find((i) => i.code === "NON_INTEGER_BARCODE_DOT");
  assert.ok(wobblyIssue, "should warn non-integer dots/module at 203 DPI");
  assert.ok(wobblyIssue.suggestion.includes("33.53 mm"), `expected snapped width suggestion, got: ${wobblyIssue.suggestion}`);

  // Exact integer width (33.53mm -> 2.000 dots/mod @ 203 DPI) must pass cleanly
  const crispDoc = {
    ...wobblyDoc,
    objects: [{ ...wobblyDoc.objects[0], width: 33.53 }],
  };
  const rCrisp = analyzePrintQuality(crispDoc, 203);
  assert.equal(rCrisp.ok, true, `expected integer-dot barcode to pass, got: ${JSON.stringify(rCrisp.issues)}`);
});

test("barcode quality uses encoded bwip-js module count and suggests widths that fit the label", () => {
  const doc = {
    id: "qa-code128-subsets",
    title: "Cafe label",
    revision: 1,
    width: 50,
    height: 30,
    settings: { unit: "mm", dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
    objects: [
      { id: "bc", name: "Barcode", kind: "barcode", x: 4, y: 19, width: 42, height: 8, content: "SKU-10042", symbology: "code128", fontSize: 3, bold: false },
    ],
  };
  const r203 = analyzePrintQuality(doc, 203);
  const issue = r203.issues.find((i) => i.code === "NON_INTEGER_BARCODE_DOT");
  assert.ok(issue, "42mm SKU-10042 at 203 DPI is not an integer number of dots per module");
  assert.ok(issue.message.includes("2.73 dots/mod"), `expected encoded module count 123 (2.73 dots/mod), got: ${issue.message}`);
  assert.ok(issue.suggestion.includes("30.78 mm"), `expected feasible 2-dot suggestion, got: ${issue.suggestion}`);
  assert.ok(issue.suggestion.includes("300 DPI"), "300 DPI resolves this layout to 4.03 dots/mod");
  assert.equal(issue.suggestion.includes("50.3"), false, "suggestion must not exceed the 50mm label");

  const r300 = analyzePrintQuality({ ...doc, settings: { ...doc.settings, dpi: 300 } }, 300);
  assert.equal(r300.ok, true, `300 DPI should be crisp, got: ${JSON.stringify(r300.issues)}`);

  const rSnapped = analyzePrintQuality({ ...doc, objects: [{ ...doc.objects[0], width: 30.78 }] }, 203);
  assert.equal(rSnapped.ok, true, `30.78mm should snap cleanly at 203 DPI, got: ${JSON.stringify(rSnapped.issues)}`);
});

test("buildBarcodeDpiFitPlan recalculates barcode widths to integer dots that fit the label", () => {
  const makeDoc = (x, width, dpi = 203) => ({
    id: "qa-fit-plan",
    title: "Cafe label",
    revision: 1,
    width: 50,
    height: 30,
    settings: { unit: "mm", dpi, gridVisible: true, snapToGrid: false, gridStep: 1 },
    objects: [
      { id: "bc", name: "Barcode", kind: "barcode", x, y: 19, width, height: 8, content: "SKU-10042", symbology: "code128", fontSize: 3, bold: false },
    ],
  });

  // Seed-like layout at x=4, width=42: 3 dots/mod would be 46.17 mm (x+width 50.17 > 50),
  // so the fitter falls back to 2 dots/mod = 30.78 mm.
  const docA = makeDoc(4, 42);
  const planA = buildBarcodeDpiFitPlan(docA, 203);
  assert.equal(planA.commands.length, 1);
  assert.equal(planA.fixes[0].dots, 2);
  assert.equal(planA.fixes[0].width, 30.78);
  assert.equal(planA.commands[0].op, "update");
  assert.deepEqual(planA.commands[0].changes, { width: 30.78 });
  const fixedA = structuredClone(docA);
  Object.assign(fixedA.objects[0], planA.commands[0].changes);
  const reportA = analyzePrintQuality(fixedA, 203);
  assert.equal(reportA.ok, true, `auto-fit should clear warnings, got: ${JSON.stringify(reportA.issues)}`);

  // Template-like layout at x=3, width=44: 3 dots/mod = 46.17 mm fits (x+width 49.17 <= 50).
  const docB = makeDoc(3, 44);
  const planB = buildBarcodeDpiFitPlan(docB, 203);
  assert.equal(planB.commands.length, 1);
  assert.equal(planB.fixes[0].dots, 3);
  assert.equal(planB.fixes[0].width, 46.17);
  const fixedB = structuredClone(docB);
  Object.assign(fixedB.objects[0], planB.commands[0].changes);
  assert.equal(analyzePrintQuality(fixedB, 203).ok, true);

  // Already crisp at 203 DPI and at 300 DPI -> no commands.
  assert.equal(buildBarcodeDpiFitPlan({ ...docA, objects: [{ ...docA.objects[0], width: 30.78 }] }, 203).commands.length, 0);
  assert.equal(buildBarcodeDpiFitPlan(makeDoc(4, 42, 300), 300).commands.length, 0);
});

test("local folder save picks safe JSON filenames for label titles", () => {
  assert.equal(sanitizeLabelFileName("Cafe / Roast: #1"), "Cafe - Roast- #1.json");
  assert.equal(sanitizeLabelFileName("  "), "Untitled Label.json");
  assert.equal(sanitizeLabelFileName("already.json"), "already.json");
  assert.equal(sanitizeLabelFileName("report.JSON"), "report.JSON");
  assert.equal(sanitizeLabelFileName("bad\\name*?.json"), "bad-name-.json");
  assert.ok(sanitizeLabelFileName("x".repeat(120)).length <= 80);
});

test("all built-in industry templates open with a clean print quality report", () => {
  const failing = [];
  for (const template of INDUSTRY_TEMPLATES) {
    const report = analyzePrintQuality(template.doc);
    if (!report.ok) {
      failing.push({
        id: template.id,
        issues: report.issues.map((i) => `${i.code}:${i.elementId}:${i.message}`),
      });
    }
  }
  assert.deepEqual(failing, []);
});
