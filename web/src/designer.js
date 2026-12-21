export const MM_PER_INCH = 25.4;

/**
 * Converts physical mm to rounded integer dots for a given DPI.
 * Never mutates source mm geometry.
 */
export function mmToDots(mm, dpi) {
  if (!Number.isFinite(mm) || mm < 0 || !Number.isFinite(dpi) || dpi <= 0) {
    throw new RangeError("Invalid mm or dpi");
  }
  return Math.round((mm * dpi) / MM_PER_INCH);
}

/**
 * Creates a default v1.0 LabelDocument matching crates/label-document schema.
 */
export function createDefaultDocument() {
  return {
    schema_version: { major: 1, minor: 0 },
    id: "tpl-default",
    name: "Shipping 100x50 mm",
    page: {
      width_mm: 100,
      height_mm: 50,
      gap_mm: 3,
      margin_left_mm: 0,
      margin_top_mm: 0,
      across: 1,
      rotation_deg: 0
    },
    elements: [
      {
        type: "shape",
        id: "border-1",
        kind: "Rectangle",
        x_mm: 2,
        y_mm: 2,
        width_mm: 96,
        height_mm: 46,
        stroke_mm: 0.4,
        filled: false
      },
      {
        type: "text",
        id: "txt-1",
        x_mm: 6,
        y_mm: 6,
        width_mm: 70,
        height_mm: 10,
        font_family: "Noto Sans Thai",
        font_size_pt: 12,
        bold: true,
        italic: false,
        align: "Left",
        content: "Universal Product Label",
        binding: { key: "product_name", default_value: "Universal Product Label" }
      },
      {
        type: "barcode",
        id: "bc-1",
        x_mm: 6,
        y_mm: 20,
        narrow_bar_mm: 0.25,
        height_mm: 15,
        symbology: "Code128",
        human_readable: true,
        payload: "A5-0001",
        binding: { key: "sku", default_value: "A5-0001" }
      },
      {
        type: "rfid_inlay",
        id: "rfid-1",
        x_mm: 15,
        y_mm: 16,
        width_mm: 70,
        height_mm: 18,
        scheme: "Sgtin96",
        epc_or_payload: "3034257BF400B78000000001",
        binding: null,
        non_printing_overlay: true
      }
    ]
  };
}

/**
 * Undo/redo history store for immutable document snapshots.
 */
export class DesignerStore {
  constructor(initialDoc) {
    this.past = [];
    this.present = structuredClone(initialDoc);
    this.future = [];
  }

  commit(nextDoc) {
    this.past.push(structuredClone(this.present));
    this.present = structuredClone(nextDoc);
    this.future = [];
    return this.present;
  }

  canUndo() {
    return this.past.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  undo() {
    if (!this.canUndo()) return this.present;
    this.future.push(structuredClone(this.present));
    this.present = this.past.pop();
    return this.present;
  }

  redo() {
    if (!this.canRedo()) return this.present;
    this.past.push(structuredClone(this.present));
    this.present = this.future.pop();
    return this.present;
  }
}

export function parseCsvRows(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    const row = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? "";
    });
    return row;
  });
}

export function resolveElementValue(el, row) {
  const fallback = el.type === "text" ? el.content : el.payload ?? "";
  if (!el.binding || !el.binding.key) return fallback;
  if (row && Object.prototype.hasOwnProperty.call(row, el.binding.key)) {
    return row[el.binding.key];
  }
  return el.binding.default_value ?? fallback;
}

export function validateGs1Ai(payload) {
  if (typeof payload !== "string" || payload.trim() === "") {
    return { valid: false, reason: "Empty GS1 payload" };
  }
  const aiMatches = [...payload.matchAll(/\((\d{2,4})\)([^(]+)/g)];
  if (aiMatches.length === 0) {
    return { valid: false, reason: "Expected GS1 AI format like (01)01234567890128" };
  }
  for (const [, ai, val] of aiMatches) {
    if (ai === "01" && !/^\d{14}$/.test(val.trim())) {
      return { valid: false, reason: "AI (01) GTIN must be 14 digits" };
    }
    if (ai === "00" && !/^\d{18}$/.test(val.trim())) {
      return { valid: false, reason: "AI (00) SSCC must be 18 digits" };
    }
  }
  return { valid: true, reason: null };
}

export function exportDocumentJson(doc) {
  return JSON.stringify(doc, null, 2);
}

export function importDocumentJson(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  if (!parsed?.schema_version || parsed.schema_version.major !== 1) {
    throw new Error("Unsupported document schema version");
  }
  if (!parsed?.page || parsed.page.width_mm <= 0 || parsed.page.height_mm <= 0) {
    throw new Error("Invalid page dimensions");
  }
  return parsed;
}

/**
 * Formats a deterministic counter/serialization value without mutating source template.
 */
export function formatCounter(prefix, start, step, index, padWidth = 4) {
  const value = start + step * index;
  const num = String(value).padStart(padWidth, "0");
  return `${prefix}${num}`;
}

/**
 * Computes physical X offsets (mm) for multi-across label rows.
 */
export function computeMultiAcrossOffsetsMm(page) {
  const across = Math.max(1, Number(page.across) || 1);
  const gap = Math.max(0, Number(page.gap_mm) || 0);
  const left = Math.max(0, Number(page.margin_left_mm) || 0);
  const offsets = [];
  for (let i = 0; i < across; i++) {
    offsets.push(left + i * (page.width_mm + gap));
  }
  return offsets;
}
