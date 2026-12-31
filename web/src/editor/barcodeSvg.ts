import bwipjs from 'bwip-js/browser';

const RETAIL_BAR_MODULES: Record<string, number> = {
  ean13: 95,
  ean8: 67,
  upca: 95,
  upce: 51,
};

export function isRetailBarcodeSymbology(symbology: string | undefined): boolean {
  return Boolean(symbology && RETAIL_BAR_MODULES[symbology.toLowerCase()]);
}

/**
 * Renders retail GS1/EAN/UPC barcodes (EAN-13, EAN-8, UPC-A, UPC-E) with native
 * bwip-js extended guard bars and split human-readable digits (e.g., leading digit
 * outside left guard bar + two 6-digit groups between guard bars for EAN-13).
 *
 * The returned viewBox maps 0..widthMm strictly to the bar module span so
 * integer-dot DPI snapping remains 1:1, while overflow="visible" lets the
 * leading/trailing digits sit cleanly in the quiet zones.
 */
export function renderRetailBarcodeSvgParts(
  symbology: string,
  content: string,
  widthMm: number,
  heightMm: number,
): { viewBox: string; innerHtml: string } | null {
  const sym = (symbology || '').toLowerCase();
  const barModules = RETAIL_BAR_MODULES[sym];
  if (!barModules) return null;

  try {
    const scale = 3;
    const barsWidth = barModules * scale;
    const targetTotalPx = barsWidth * (Math.max(1, heightMm) / Math.max(1, widthMm));
    const barsPx = Math.max(18, targetTotalPx - 28);
    const heightParam = Math.max(3, Math.min(60, Number((barsPx / (2.8346 * scale)).toFixed(2))));

    const rawSvg = bwipjs.toSVG({
      bcid: sym,
      text: content || 'SAMPLE',
      scale,
      height: heightParam,
      includetext: true,
    });

    const vbMatch = rawSvg.match(/viewBox="0 0 \d+(?:\.\d+)? (\d+(?:\.\d+)?)"/);
    const firstXMatch = rawSvg.match(/M(\d+(?:\.\d+)?) /);
    const innerMatch = rawSvg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/);
    if (!vbMatch || !firstXMatch || !innerMatch) return null;

    const vbH = Number(vbMatch[1]);
    const shiftX = Math.max(0, Number((Number(firstXMatch[1]) - scale / 2).toFixed(2)));
    const innerHtml = innerMatch[1].replace(
      /<path stroke="#000000"/g,
      '<path shape-rendering="crispEdges" stroke="#000000"',
    );

    return {
      viewBox: `${shiftX} 0 ${barsWidth} ${vbH}`,
      innerHtml,
    };
  } catch {
    return null;
  }
}

export function renderStandardBarcodeSvg(symbology: string, content: string): string | null {
  try {
    const is2d = symbology === 'qrcode' || symbology === 'datamatrix' || symbology === 'pdf417';
    const rawSvg = bwipjs.toSVG({
      bcid: symbology || 'code128',
      text: content || 'SAMPLE',
      scale: 3,
      includetext: false,
      ...(is2d ? { paddingwidth: 2, paddingheight: 2 } : { height: 10 }),
      ...(symbology === 'code93' ? { includecheck: true } : {}),
    });
    const par = is2d ? 'xMidYMid meet' : 'none';
    return rawSvg.replace(
      '<svg ',
      `<svg shape-rendering="crispEdges" style="width:100%;height:100%;display:block" preserveAspectRatio="${par}" `,
    );
  } catch {
    return null;
  }
}
