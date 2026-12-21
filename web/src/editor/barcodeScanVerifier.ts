import bwipjs from 'bwip-js/browser';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import type { LabelObject } from '../types';

export type ScanVerifyStatus = 'pass' | 'mismatch' | 'fail' | 'unsupported' | 'error';

export interface BarcodeScanResult {
  status: ScanVerifyStatus;
  expectedText: string;
  decodedText: string | null;
  detectedFormat: string | null;
  widthDots: number;
  heightDots: number;
  dpi: number;
  elapsedMs: number;
  previewDataUrl: string | null;
  message: string;
}

const SYMBOLOGY_TO_ZXING_FORMAT: Record<string, BarcodeFormat> = {
  qrcode: BarcodeFormat.QR_CODE,
  datamatrix: BarcodeFormat.DATA_MATRIX,
  code128: BarcodeFormat.CODE_128,
  code39: BarcodeFormat.CODE_39,
  code93: BarcodeFormat.CODE_93,
  ean13: BarcodeFormat.EAN_13,
  ean8: BarcodeFormat.EAN_8,
  upca: BarcodeFormat.UPC_A,
  interleaved2of5: BarcodeFormat.ITF,
  itf: BarcodeFormat.ITF,
  codabar: BarcodeFormat.CODABAR,
  pdf417: BarcodeFormat.PDF_417,
  azteccode: BarcodeFormat.AZTEC,
};

function loadSvgImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to rasterize barcode SVG'));
    };
    img.src = url;
  });
}

function decodeLuminance(
  luminances: Uint8ClampedArray,
  width: number,
  height: number,
  format?: BarcodeFormat,
): { text: string; format: string } | null {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  if (format !== undefined) {
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [format]);
  }
  const reader = new MultiFormatReader();
  reader.setHints(hints);
  try {
    const source = new RGBLuminanceSource(luminances, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const result = reader.decode(bitmap);
    return {
      text: result.getText(),
      format: BarcodeFormat[result.getBarcodeFormat()] || String(result.getBarcodeFormat()),
    };
  } catch {
    return null;
  }
}

/**
 * Rasterize a barcode/QR object to exact 1-bit thermal dots at the target DPI
 * and verify readability using ZXing's image-based decoder.
 *
 * Note: This verifies digital 1-bit raster decodability only; physical thermal
 * print acceptance still requires scanning a printed label with a real reader.
 */
export async function verifyBarcodeScanFromImage(
  obj: LabelObject,
  dpi: number,
): Promise<BarcodeScanResult> {
  const start = performance.now();
  const safeDpi = Math.max(72, Number(dpi) || 203);
  const dotsPerMm = safeDpi / 25.4;
  const symbology = (obj.symbology || 'code128').toLowerCase();
  const is2d = symbology === 'qrcode' || symbology === 'datamatrix';
  const expectedText = (obj.content || 'SAMPLE').trim();

  const widthDots = Math.max(1, Math.round(obj.width * dotsPerMm));
  const heightDots = Math.max(1, Math.round(obj.height * dotsPerMm));
  const quietPadDots = Math.max(8, Math.round((is2d ? 2.0 : 2.5) * dotsPerMm));
  const canvasW = widthDots + quietPadDots * 2;
  const canvasH = heightDots + quietPadDots * 2;

  try {
    const svg = bwipjs
      .toSVG({
        bcid: symbology || 'code128',
        text: expectedText || 'SAMPLE',
        scale: 2,
        includetext: false,
        ...(is2d ? { paddingwidth: 2, paddingheight: 2 } : { height: 10 }),
        ...(symbology === 'code93' ? { includecheck: true } : {}),
      })
      .replace(
        '<svg ',
        `<svg shape-rendering="crispEdges" preserveAspectRatio="${is2d ? 'xMidYMid meet' : 'none'}" `,
      );

    const img = await loadSvgImage(svg);
    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, quietPadDots, quietPadDots, widthDots, heightDots);

    // Threshold strictly to 1-bit black/white to mirror thermal output
    const imgData = ctx.getImageData(0, 0, canvasW, canvasH);
    const px = imgData.data;
    const luminances = new Uint8ClampedArray(canvasW * canvasH);
    for (let i = 0, p = 0; i < luminances.length; i += 1, p += 4) {
      const luma = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
      const bit = luma < 128 ? 0 : 255;
      luminances[i] = bit;
      px[p] = bit;
      px[p + 1] = bit;
      px[p + 2] = bit;
      px[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    const previewDataUrl = canvas.toDataURL('image/png');

    const format = SYMBOLOGY_TO_ZXING_FORMAT[symbology];
    const decoded = decodeLuminance(luminances, canvasW, canvasH, format)
      ?? (format !== undefined ? decodeLuminance(luminances, canvasW, canvasH) : null);

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));

    if (!decoded) {
      return {
        status: format === undefined ? 'unsupported' : 'fail',
        expectedText,
        decodedText: null,
        detectedFormat: null,
        widthDots,
        heightDots,
        dpi: safeDpi,
        elapsedMs,
        previewDataUrl,
        message:
          format === undefined
            ? `ไม่รองรับการถอดรหัสภาพสำหรับชนิด ${symbology.toUpperCase()}`
            : `อ่านไม่ออกที่ ${safeDpi} DPI (${widthDots}×${heightDots} dots) — ลองขยายขนาดหรือเปลี่ยนเป็น 300 DPI`,
      };
    }

    const normalizedExpected = expectedText.trim();
    const normalizedDecoded = decoded.text.trim();
    const matches =
      normalizedDecoded === normalizedExpected
      || (symbology === 'ean13' && normalizedDecoded.startsWith(normalizedExpected.slice(0, 12)))
      || (symbology === 'upca' && normalizedDecoded.endsWith(normalizedExpected.slice(0, 11)));

    return {
      status: matches ? 'pass' : 'mismatch',
      expectedText,
      decodedText: decoded.text,
      detectedFormat: decoded.format,
      widthDots,
      heightDots,
      dpi: safeDpi,
      elapsedMs,
      previewDataUrl,
      message: matches
        ? `อ่านออกจริงจากภาพ 1-bit (${decoded.text}) · ${widthDots}×${heightDots} dots @ ${safeDpi} DPI`
        : `อ่านได้ "${decoded.text}" แต่ไม่ตรงกับค่าที่ออกแบบ "${expectedText}"`,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      status: 'error',
      expectedText,
      decodedText: null,
      detectedFormat: null,
      widthDots,
      heightDots,
      dpi: safeDpi,
      elapsedMs,
      previewDataUrl: null,
      message: err instanceof Error ? err.message : 'ไม่สามารถสร้างภาพทดสอบได้',
    };
  }
}
