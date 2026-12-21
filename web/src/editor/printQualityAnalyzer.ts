import type { LabelDocument, LabelObject } from '../types';

export type QualitySeverity = 'warning' | 'error';

export type QualityIssueCode =
  | 'SMALL_TEXT'
  | 'SMALL_THAI_TEXT'
  | 'BARCODE_SUB_DOT'
  | 'BARCODE_SHORT_HEIGHT'
  | 'NON_INTEGER_BARCODE_DOT'
  | 'QR_TOO_SMALL'
  | 'THIN_LINE'
  | 'CLIPPED_OBJECT'
  | 'PADDING_OVERFLOW'
  | 'BARCODE_OVERLAP';

export interface QualityIssue {
  elementId: string;
  elementName: string;
  severity: QualitySeverity;
  code: QualityIssueCode;
  message: string;
  suggestion: string;
}

export interface QualityReport {
  dpi: number;
  issues: QualityIssue[];
  errorCount: number;
  warningCount: number;
  ok: boolean;
}

const THAI_REGEX = /[\u0E00-\u0E7F]/;

function estimateBarcodeModules(obj: LabelObject): number {
  const sym = (obj.symbology || 'code128').toLowerCase();
  const len = Math.max(1, (obj.content || 'SAMPLE').length);
  if (sym === 'ean13') return 95;
  if (sym === 'upca') return 95;
  if (sym === 'ean8') return 67;
  if (sym === 'code39') return len * 13 + 35;
  if (sym === 'interleaved2of5') return Math.ceil(len / 2) * 14 + 9;
  if (sym === 'qrcode') return Math.max(21, Math.min(57, 21 + Math.floor((len - 1) / 14) * 4));
  if (sym === 'datamatrix') return Math.max(14, Math.min(48, 12 + Math.ceil(len / 10) * 4));
  // Code 128 default (start + data + check + stop, ~11 modules/char + quiet zone margin)
  return len * 11 + 35;
}

export interface BarcodeMetrics {
  is2d: boolean;
  symbology: string;
  modules: number;
  renderModules: number;
  widthDots: number;
  dotsPerModule: number;
  xDimMm: number;
  xDimMil: number;
  quietZoneMinMm: number;
  nearestIntDots: number;
  fracErr: number;
  snappedWidthMm: number;
  isIntegerCrisp: boolean;
  grade: 'crisp' | 'wobbly' | 'tight' | 'subdot' | 'small';
}

export function getBarcodeMetrics(obj: LabelObject, dpi: number): BarcodeMetrics {
  const safeDpi = Math.max(72, Number(dpi) || 203);
  const dotsPerMm = safeDpi / 25.4;
  const symbology = (obj.symbology || 'code128').toLowerCase();
  const is2d = symbology === 'qrcode' || symbology === 'datamatrix';
  const modules = estimateBarcodeModules(obj);
  // LabelCanvas / LabelSvgRenderer / barcodeScanVerifier render 2D codes with
  // bwip-js paddingwidth/paddingheight = 2 (+1 module quiet zone per side = +2 total).
  const renderModules = is2d ? modules + 2 : modules;
  const sizeMm = is2d ? Math.min(obj.width, obj.height) : obj.width;
  const widthDots = Math.max(1, Math.round(sizeMm * dotsPerMm));
  const dotsPerModule = widthDots / renderModules;
  const xDimMm = (25.4 / safeDpi) * dotsPerModule;
  const xDimMil = xDimMm / 0.0254;
  const quietModules = symbology === 'qrcode' ? 4 : symbology === 'datamatrix' ? 1 : 10;
  const quietZoneMinMm = Number((quietModules * xDimMm).toFixed(2));
  const nearestIntDots = Math.max(1, Math.round(dotsPerModule));
  const fracErr = Math.abs(dotsPerModule - nearestIntDots);
  const snappedWidthMm = Number(((nearestIntDots * renderModules) / dotsPerMm).toFixed(2));
  const isIntegerCrisp = dotsPerModule >= (is2d ? 2.0 : 1.35) && (dotsPerModule >= 4.0 || fracErr <= 0.12);

  let grade: BarcodeMetrics['grade'] = 'crisp';
  if (dotsPerModule < 1.0) grade = 'subdot';
  else if (is2d ? dotsPerModule < 2.0 : dotsPerModule < 1.35) grade = 'tight';
  else if (symbology === 'qrcode' && sizeMm < 10) grade = 'small';
  else if (!is2d && dotsPerModule < 4.0 && fracErr > 0.12) grade = 'wobbly';

  return {
    is2d,
    symbology,
    modules,
    renderModules,
    widthDots,
    dotsPerModule,
    xDimMm,
    xDimMil,
    quietZoneMinMm,
    nearestIntDots,
    fracErr,
    snappedWidthMm,
    isIntegerCrisp,
    grade,
  };
}

/**
 * Analyze label printability at the target DPI (matching codes & thresholds in
 * `crates/quality-analyzer/src/lib.rs`, extended with Thai legibility, QR, padding, and barcode overlap checks).
 */
export function analyzePrintQuality(doc: LabelDocument, dpiOverride?: number): QualityReport {
  const dpi = Math.max(72, Number(dpiOverride ?? doc.settings.dpi) || 203);
  const dotsPerMm = dpi / 25.4;
  const issues: QualityIssue[] = [];

  const padL = Math.max(0, doc.settings.marginLeftMm ?? 0);
  const padR = Math.max(0, doc.settings.marginRightMm ?? 0);
  const padT = Math.max(0, doc.settings.marginTopMm ?? 0);
  const padB = Math.max(0, doc.settings.marginBottomMm ?? 0);
  const hasPadding = padL > 0 || padR > 0 || padT > 0 || padB > 0;

  for (const obj of doc.objects) {
    const name = obj.name || obj.kind;

    // 1. Canvas clipping check
    if (obj.x < -0.05 || obj.y < -0.05 || obj.x + obj.width > doc.width + 0.05 || obj.y + obj.height > doc.height + 0.05) {
      issues.push({
        elementId: obj.id,
        elementName: name,
        severity: 'warning',
        code: 'CLIPPED_OBJECT',
        message: 'วัตถุล้นเกินขอบฉลากจริง บางส่วนจะไม่ถูกพิมพ์',
        suggestion: 'ย่อขนาดหรือขยับวัตถุกลับเข้ามาภายในกรอบฉลาก',
      });
    } else if (
      hasPadding &&
      (obj.x < padL - 0.05 ||
        obj.y < padT - 0.05 ||
        obj.x + obj.width > doc.width - padR + 0.05 ||
        obj.y + obj.height > doc.height - padB + 0.05)
    ) {
      issues.push({
        elementId: obj.id,
        elementName: name,
        severity: 'warning',
        code: 'PADDING_OVERFLOW',
        message: 'วัตถุล้ำเข้าไปในระยะ Padding ด้านในฉลาก',
        suggestion: 'ขยับวัตถุให้อยู่ภายในเส้นประกรอบปลอดภัย',
      });
    }

    // 2. Text legibility check (matches SMALL_TEXT < 12 dots in Rust quality-analyzer)
    if (obj.kind === 'text') {
      const heightDots = obj.fontSize * dotsPerMm;
      const isThai = THAI_REGEX.test(obj.content || '');
      if (isThai && heightDots < 16) {
        const minMm = Math.ceil((16 / dotsPerMm) * 10) / 10;
        issues.push({
          elementId: obj.id,
          elementName: name,
          severity: heightDots < 12 ? 'error' : 'warning',
          code: 'SMALL_THAI_TEXT',
          message: `ข้อความภาษาไทยสูง ~${heightDots.toFixed(1)} dots ที่ ${dpi} DPI (สระบน-ล่างอาจขาด)`,
          suggestion: `เพิ่ม Font Size เป็นอย่างน้อย ${minMm.toFixed(1)} mm หรือเปลี่ยนเป็น 300 DPI`,
        });
      } else if (heightDots < 12) {
        const minMm = Math.ceil((12 / dotsPerMm) * 10) / 10;
        issues.push({
          elementId: obj.id,
          elementName: name,
          severity: 'warning',
          code: 'SMALL_TEXT',
          message: `ตัวอักษรสูง ~${heightDots.toFixed(1)} dots ที่ ${dpi} DPI (< 12 dots)`,
          suggestion: `เพิ่ม Font Size เป็นอย่างน้อย ${minMm.toFixed(1)} mm หรือเปลี่ยนเป็น 300 DPI`,
        });
      }
    }

    // 3. Barcode / QR module-width check (matches BARCODE_SUB_DOT < 1 dot in Rust quality-analyzer)
    if (obj.kind === 'barcode') {
      const sym = (obj.symbology || 'code128').toLowerCase();
      const is2d = sym === 'qrcode' || sym === 'datamatrix';
      const modules = estimateBarcodeModules(obj);
      if (is2d) {
        const renderModules = modules + 2;
        const sideMm = Math.min(obj.width, obj.height);
        const dotsPerModule = (sideMm * dotsPerMm) / renderModules;
        if (dotsPerModule < 2.0) {
          const recMm = Math.ceil((renderModules * 2.0) / dotsPerMm);
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: dotsPerModule < 1.0 ? 'error' : 'warning',
            code: 'QR_TOO_SMALL',
            message: `${sym.toUpperCase()} มีขนาด ~${dotsPerModule.toFixed(2)} dots/module ที่ ${dpi} DPI`,
            suggestion: `ขยายขนาดเป็น ≥ ${recMm}×${recMm} mm หรือเปลี่ยนเป็น 300 DPI`,
          });
        } else if (sym === 'qrcode' && sideMm < 10) {
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'warning',
            code: 'QR_TOO_SMALL',
            message: `QR Code ขนาด ${sideMm.toFixed(1)}×${sideMm.toFixed(1)} mm (< 10 mm) อาจสแกนด้วยกล้องมือถือยาก`,
            suggestion: 'แนะนำขยายขนาดเป็น ≥ 10×10 mm (เช่นกด Snap 4d หรือ 5d)',
          });
        }
      } else {
        const widthDots = Math.round(obj.width * dotsPerMm);
        const narrowDots = widthDots / modules;
        const xDimMm = (25.4 / dpi) * narrowDots;
        const xDimMil = xDimMm / 0.0254;
        const nearestInt = Math.max(1, Math.round(narrowDots));
        const fracErr = Math.abs(narrowDots - nearestInt);
        const snappedWidthMm = Number(((nearestInt * modules) / dotsPerMm).toFixed(2));

        if (narrowDots < 1.0) {
          const recWidthMm = Math.ceil((modules * 1.0) / dotsPerMm);
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'error',
            code: 'BARCODE_SUB_DOT',
            message: `แท่งบาร์โค้ดแคบสุด ~${narrowDots.toFixed(2)} dots (${xDimMil.toFixed(1)} mil, < 1 dot) ที่ ${dpi} DPI สแกนอาจไม่ออก`,
            suggestion: `ขยายความกว้างเป็น ≥ ${recWidthMm} mm หรือเปลี่ยนเป็น 300 DPI`,
          });
        } else if (narrowDots < 1.35) {
          const recWidthMm = Number(((2 * modules) / dotsPerMm).toFixed(1));
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'warning',
            code: 'BARCODE_SUB_DOT',
            message: `แท่งบาร์โค้ดค่อนข้างชิด (${xDimMm.toFixed(3)} mm · ${xDimMil.toFixed(1)} mil · ${narrowDots.toFixed(2)} dots/mod) ที่ ${dpi} DPI`,
            suggestion: `แนะนำขยายกว้างเป็น ${recWidthMm} mm (2.0 dots/mod) หรือเปลี่ยนเป็น 300 DPI`,
          });
        } else if (narrowDots < 4.0 && fracErr > 0.12) {
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'warning',
            code: 'NON_INTEGER_BARCODE_DOT',
            message: `X-dim ${xDimMm.toFixed(3)} mm (${xDimMil.toFixed(1)} mil · ${narrowDots.toFixed(2)} dots/mod) ไม่ลงตัวจำนวนเต็มที่ ${dpi} DPI แท่งอาจหนา/บางแกว่ง`,
            suggestion: `ปรับความกว้างเป็น ${snappedWidthMm} mm เพื่อได้ ${nearestInt}.000 dots/mod คมที่สุด หรือเปลี่ยนเป็น 300 DPI`,
          });
        }

        if (obj.height < 6) {
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'warning',
            code: 'BARCODE_SHORT_HEIGHT',
            message: `ความสูงบาร์โค้ด ${obj.height.toFixed(1)} mm อาจสั้นเกินไปสำหรับเครื่องสแกนบางรุ่น`,
            suggestion: 'แนะนำความสูงบาร์โค้ด 1D อย่างน้อย 8 mm',
          });
        }
      }

      // 4. Barcode / QR overlap check (text, image, or another barcode overlapping scannable area)
      const eps = 0.25;
      for (const other of doc.objects) {
        if (other.id === obj.id) continue;
        if (other.kind !== 'text' && other.kind !== 'image' && other.kind !== 'barcode') continue;
        const overlaps =
          obj.x < other.x + other.width - eps &&
          obj.x + obj.width > other.x + eps &&
          obj.y < other.y + other.height - eps &&
          obj.y + obj.height > other.y + eps;
        if (overlaps) {
          issues.push({
            elementId: other.id,
            elementName: other.name || other.kind,
            severity: 'error',
            code: 'BARCODE_OVERLAP',
            message: `ซ้อนทับกับบาร์โค้ด/QR "${name}" ทำให้เครื่องสแกนอาจอ่านพลาดหรืออ่านไม่ออก`,
            suggestion: `ขยับหรือลดขนาด "${other.name || other.kind}" ให้ไม่ทับพื้นที่บาร์โค้ด`,
          });
        }
      }
    }

    // 5. Thin line check (matching THIN_LINE < 1 dot)
    if (obj.kind === 'line' || obj.kind === 'box') {
      const strokeDots = 0.35 * dotsPerMm;
      if (strokeDots < 1.0) {
        issues.push({
          elementId: obj.id,
          elementName: name,
          severity: 'warning',
          code: 'THIN_LINE',
          message: `เส้นกรอบบาง ~${strokeDots.toFixed(2)} dots (< 1 dot) ที่ ${dpi} DPI`,
          suggestion: 'เพิ่มความหนาเส้นหรือเปลี่ยนเป็น 300 DPI',
        });
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return {
    dpi,
    issues,
    errorCount,
    warningCount,
    ok: errorCount === 0 && warningCount === 0,
  };
}
