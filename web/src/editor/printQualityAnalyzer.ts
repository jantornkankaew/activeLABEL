import bwipjs from 'bwip-js/browser';
import type { Command, LabelDocument, LabelObject } from '../types';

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
  relatedId?: string;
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

const lineModuleCache = new Map<string, number>();

/**
 * Actual module count emitted by bwip-js for 1D barcodes (Code 128 auto-subsets
 * digits into subset C, so a naive `len * 11 + 35` guess overestimates).
 */
export function getLineBarcodeModules(symbology: string, content: string): number | null {
  const sym = (symbology || 'code128').toLowerCase();
  if (sym === 'qrcode' || sym === 'datamatrix') return null;
  const text = content || 'SAMPLE';
  const key = `${sym}:${text}`;
  const cached = lineModuleCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const svg = bwipjs.toSVG({
      bcid: sym || 'code128',
      text,
      scale: 2,
      includetext: false,
      ...(sym === 'code93' ? { includecheck: true } : {}),
    });
    const m = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) /);
    if (m) {
      // scale:2 keeps exact integer module widths; divide back to module units.
      const modules = Math.max(10, Math.round(Number(m[1]) / 2));
      if (lineModuleCache.size > 500) lineModuleCache.clear();
      lineModuleCache.set(key, modules);
      return modules;
    }
  } catch {
    // fall back to the approximation below
  }
  return null;
}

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

function getBarcodeModules(obj: LabelObject): number {
  const sym = (obj.symbology || 'code128').toLowerCase();
  if (sym === 'qrcode' || sym === 'datamatrix') {
    return estimateBarcodeModules(obj);
  }
  return getLineBarcodeModules(sym, obj.content || 'SAMPLE') ?? estimateBarcodeModules(obj);
}

export interface BarcodeDpiFit {
  objectId: string;
  objectName: string;
  is2d: boolean;
  modules: number;
  dotsPerModuleBefore: number;
  dotsPerModule: number;
  dots: number;
  width: number;
  height: number;
  changed: boolean;
}

export interface BarcodeDpiFitPlan {
  dpi: number;
  fixes: BarcodeDpiFit[];
  commands: Command[];
}

function mmForExactDots(dots: number, dotsPerMm: number): number {
  const raw = dots / dotsPerMm;
  for (const digits of [2, 3, 4]) {
    const rounded = Number(raw.toFixed(digits));
    if (Math.round(rounded * dotsPerMm) === dots) return rounded;
  }
  return Number(raw.toFixed(4));
}

/**
 * Recalculate a barcode's size so every module lands on an exact integer
 * number of printer dots at the target DPI, without exceeding the label's
 * right/bottom safe area. Returns null when the object is already crisp or
 * cannot be fitted at this DPI inside the current label bounds.
 */
export function computeBarcodeDpiFit(
  doc: LabelDocument,
  obj: LabelObject,
  dpi: number,
): BarcodeDpiFit | null {
  if (obj.kind !== 'barcode' || obj.locked) return null;
  const safeDpi = Math.max(72, Number(dpi) || 203);
  const dotsPerMm = safeDpi / 25.4;
  const sym = (obj.symbology || 'code128').toLowerCase();
  const is2d = sym === 'qrcode' || sym === 'datamatrix';
  // This fitter handles 1D module-width quantization (NON_INTEGER_BARCODE_DOT / sub-dot).
  if (is2d) return null;
  const modules = getBarcodeModules(obj);
  const renderModules = modules;
  const padR = Math.max(0, doc.settings.marginRightMm ?? 0);
  const maxRight = doc.width - padR;
  const widthDots = Math.max(1, Math.round(obj.width * dotsPerMm));
  const dotsPerModuleBefore = widthDots / renderModules;
  const nearest = Math.max(1, Math.round(dotsPerModuleBefore));
  const fracErr = Math.abs(dotsPerModuleBefore - nearest);
  const crisp = dotsPerModuleBefore >= 1.35 && (dotsPerModuleBefore >= 4.0 || fracErr <= 0.12);
  const needsFix = dotsPerModuleBefore < 4.0 && !crisp;
  if (!needsFix) return null;

  const availableMm = maxRight - obj.x;
  if (availableMm <= 0) return null;
  const maxDots = Math.floor(availableMm * dotsPerMm + 1e-6);
  const maxDotsPerModule = Math.floor(maxDots / renderModules);
  if (maxDotsPerModule < 2) return null;

  const preferred = Math.max(2, Math.round(dotsPerModuleBefore));
  const chosenDots = Math.max(1, Math.min(preferred, maxDotsPerModule));
  if (chosenDots < 2) return null;

  const targetSizeDots = chosenDots * renderModules;
  const targetMm = mmForExactDots(targetSizeDots, dotsPerMm);
  if (Math.round(targetMm * dotsPerMm) !== targetSizeDots) return null;
  const newWidth = targetMm;
  const newHeight = obj.height;
  if (obj.x + newWidth > maxRight + 0.05) return null;
  const changed = Math.abs(newWidth - obj.width) > 0.005;
  if (!changed) return null;

  return {
    objectId: obj.id,
    objectName: obj.name || obj.kind,
    is2d,
    modules,
    dotsPerModuleBefore,
    dotsPerModule: chosenDots,
    dots: chosenDots,
    width: newWidth,
    height: newHeight,
    changed,
  };
}

export function buildBarcodeDpiFitPlan(
  doc: LabelDocument,
  dpiOverride?: number,
): BarcodeDpiFitPlan {
  const dpi = Math.max(72, Number(dpiOverride ?? doc.settings.dpi) || 203);
  const fixes: BarcodeDpiFit[] = [];
  const commands: Command[] = [];
  for (const obj of doc.objects) {
    const fit = computeBarcodeDpiFit(doc, obj, dpi);
    if (!fit) continue;
    fixes.push(fit);
    commands.push({
      op: 'update',
      id: fit.objectId,
      changes: fit.is2d ? { width: fit.width, height: fit.height } : { width: fit.width },
    });
  }
  return { dpi, fixes, commands };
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
  const modules = getBarcodeModules(obj);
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
      const modules = getBarcodeModules(obj);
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
          const snappedFor = (dots: number) => Number(((dots * modules) / dotsPerMm).toFixed(2));
          const lowerDots = nearestInt - 1;
          const maxRight = doc.width - padR;
          const upperFits = obj.x + snappedWidthMm <= maxRight + 0.05;
          const pickDots = upperFits || lowerDots < 1 ? nearestInt : lowerDots;
          const pickWidth = snappedFor(pickDots);
          const dpm300 = Math.round(obj.width * (300 / 25.4)) / modules;
          const frac300 = Math.abs(dpm300 - Math.round(dpm300));
          const crisp300 = dpm300 >= 1.35 && (dpm300 >= 4.0 || frac300 <= 0.12);
          let suggestion = `ปรับความกว้างเป็น ${pickWidth} mm (${pickDots}.000 dots/mod ที่ ${dpi} DPI)`;
          if (!upperFits && lowerDots >= 1) {
            suggestion += ` — ${nearestInt}.000 dots/mod ต้องกว้าง ${snappedWidthMm} mm แต่เกินขอบขวา`;
          }
          if (crisp300) suggestion += ' หรือเปลี่ยนเป็น 300 DPI';
          issues.push({
            elementId: obj.id,
            elementName: name,
            severity: 'warning',
            code: 'NON_INTEGER_BARCODE_DOT',
            message: `X-dim ${xDimMm.toFixed(3)} mm (${xDimMil.toFixed(1)} mil · ${narrowDots.toFixed(2)} dots/mod) ไม่ลงตัวจำนวนเต็มที่ ${dpi} DPI — ตอนพิมพ์จริงแท่งอาจหนา/บางสลับกัน (พรีวิวเวกเตอร์จึงดูปกติ)`,
            suggestion,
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

      // 4. Barcode / QR overlap check (check actual printable ink area so transparent text padding doesn't false-alarm)
      const eps = 0.2;
      for (const other of doc.objects) {
        if (other.id === obj.id) continue;
        if (other.kind !== 'text' && other.kind !== 'image' && other.kind !== 'barcode') continue;

        let ox = other.x;
        let oy = other.y;
        let ow = other.width;
        let oh = other.height;

        if (other.kind === 'text' && !other.inverted) {
          const isSingleLine =
            !other.content.includes('\n') &&
            (other.autoSize !== false || !other.wordWrap);
          if (isSingleLine) {
            const fs = other.fontSize;
            const hasTopMark = /[\u0E31\u0E34-\u0E37\u0E47-\u0E4E]/.test(other.content);
            const hasDescender = /[\u0E38\u0E39\u0E0E\u0E0Fgjpqy,]/.test(other.content);
            const inkTop = other.y + (hasTopMark ? fs * 0.12 : fs * 0.30);
            const inkBottom = Math.min(
              other.y + other.height,
              other.y + (hasDescender ? fs * 1.32 : fs * 1.08),
            );
            if (inkBottom > inkTop) {
              oy = inkTop;
              oh = inkBottom - inkTop;
            }
          }
        }

        const overlaps =
          obj.x < ox + ow - eps &&
          obj.x + obj.width > ox + eps &&
          obj.y < oy + oh - eps &&
          obj.y + obj.height > oy + eps;
        if (overlaps) {
          issues.push({
            elementId: other.id,
            elementName: other.name || other.kind,
            relatedId: obj.id,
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

/**
 * Computes a single non-overlapping update command for an object flagged with BARCODE_OVERLAP.
 * Checks against ALL other objects on the label (not just barcodes) so moving the object
 * never lands on top of existing text/graphics. Falls back to fitting into open whitespace
 * (wrapping text if needed) when no full-width slot exists.
 */
export function buildOverlapAutoFixCommand(
  doc: LabelDocument,
  elementId: string,
): Command | null {
  const target = doc.objects.find((o) => o.id === elementId);
  if (!target || target.locked) return null;
  const others = doc.objects.filter((o) => o.id !== elementId && o.kind !== 'line');
  if (others.length === 0) return null;

  const pad = 0.8;
  const margin = 1;

  const overlapsAnyOther = (x: number, y: number, w: number, h: number) =>
    others.some((o) => {
      const gap = o.kind === 'barcode' ? 0.5 : 0.25;
      return (
        x < o.x + o.width + gap &&
        x + w > o.x - gap &&
        y < o.y + o.height + gap &&
        y + h > o.y - gap
      );
    });

  const fitsInLabel = (x: number, y: number, w: number, h: number) =>
    x >= margin &&
    y >= margin &&
    x + w <= doc.width - margin &&
    y + h <= doc.height - margin;

  // 1. Try preserving target's current width & height: neighbor positions first, then full label grid scan
  const candidates: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const o of others) {
    candidates.push(
      { x: target.x, y: o.y - target.height - pad, w: target.width, h: target.height },
      { x: target.x, y: o.y + o.height + pad, w: target.width, h: target.height },
      { x: o.x - target.width - pad, y: target.y, w: target.width, h: target.height },
      { x: o.x + o.width + pad, y: target.y, w: target.width, h: target.height },
    );
  }
  for (let y = margin; y <= doc.height - margin - target.height; y += 1.5) {
    for (let x = margin; x <= doc.width - margin - target.width; x += 2) {
      candidates.push({ x, y, w: target.width, h: target.height });
    }
  }

  let best: { x: number; y: number; w: number; h: number; wrap?: boolean; dist: number } | null = null;
  for (const c of candidates) {
    if (!fitsInLabel(c.x, c.y, c.w, c.h)) continue;
    if (overlapsAnyOther(c.x, c.y, c.w, c.h)) continue;
    const dist = Math.hypot(c.x - target.x, c.y - target.y);
    if (!best || dist < best.dist) {
      best = { ...c, dist };
    }
  }

  // 2. If no full-size slot exists, fit into open whitespace around overlapping objects (wrapping text if needed)
  if (!best) {
    const overlapping = others.filter(
      (o) =>
        target.x < o.x + o.width &&
        target.x + target.width > o.x &&
        target.y < o.y + o.height &&
        target.y + target.height > o.y,
    );
    const shrinkCandidates: Array<{ x: number; y: number; w: number; h: number; wrap?: boolean }> = [];
    for (const o of overlapping) {
      // Gap to the right of o
      const rightX = o.x + o.width + pad;
      const rightBlocker = others
        .filter((b) => b.id !== o.id && b.x > rightX && b.y < o.y + o.height && b.y + b.height > o.y)
        .sort((a, b) => a.x - b.x)[0];
      const maxRightW = (rightBlocker ? rightBlocker.x - pad : doc.width - margin) - rightX;
      if (maxRightW >= 8) {
        shrinkCandidates.push({
          x: rightX,
          y: Math.max(margin, target.y),
          w: Math.min(target.width, maxRightW),
          h: target.kind === 'text' ? Math.max(target.height, Math.min(20, doc.height - margin - Math.max(margin, target.y))) : target.height,
          wrap: target.kind === 'text',
        });
      }
      // Gap to the left of o
      const leftBlocker = others
        .filter((b) => b.id !== o.id && b.x + b.width < o.x && b.y < o.y + o.height && b.y + b.height > o.y)
        .sort((a, b) => b.x + b.width - (a.x + a.width))[0];
      const leftStart = leftBlocker ? leftBlocker.x + leftBlocker.width + pad : margin;
      const maxLeftW = o.x - pad - leftStart;
      if (maxLeftW >= 8) {
        shrinkCandidates.push({
          x: leftStart,
          y: Math.max(margin, target.y),
          w: Math.min(target.width, maxLeftW),
          h: target.kind === 'text' ? Math.max(target.height, Math.min(20, doc.height - margin - Math.max(margin, target.y))) : target.height,
          wrap: target.kind === 'text',
        });
      }
    }

    for (const c of shrinkCandidates) {
      if (!fitsInLabel(c.x, c.y, c.w, c.h)) continue;
      if (overlapsAnyOther(c.x, c.y, c.w, c.h)) continue;
      const dist = Math.hypot(c.x - target.x, c.y - target.y) + Math.abs(c.w - target.width) * 0.25;
      if (!best || dist < best.dist) {
        best = { ...c, dist };
      }
    }
  }

  if (!best) return null;
  const changes: Partial<Omit<LabelObject, 'id' | 'kind'>> = {
    x: Number(best.x.toFixed(2)),
    y: Number(best.y.toFixed(2)),
  };
  if (Math.abs(best.w - target.width) > 0.05) {
    changes.width = Number(best.w.toFixed(2));
  }
  if (Math.abs(best.h - target.height) > 0.05) {
    changes.height = Number(best.h.toFixed(2));
  }
  if (best.wrap && target.kind === 'text') {
    changes.autoSize = false;
    changes.wordWrap = true;
  }
  return { op: 'update', id: target.id, changes };
}
