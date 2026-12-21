import type { LabelDocument } from '../types';

export interface PaperMargins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface MultiAcrossLayout {
  doc: LabelDocument;
  cols: number;
  rows: number;
  perPage: number;
  usedWidthMm: number;
  usedHeightMm: number;
  paperWidthMm: number;
  paperHeightMm: number;
  leftOffsetMm: number;
  rightOffsetMm: number;
  topOffsetMm: number;
  bottomOffsetMm: number;
  innerMargins: PaperMargins;
}

/**
 * Compute how many labels of `labelSizeMm` fit along `paperSizeMm`
 * given `gapMm` between labels.
 */
export function computeLabelsAcross(
  labelSizeMm: number,
  paperSizeMm: number,
  gapMm: number,
): number {
  const w = Math.max(1, labelSizeMm);
  const g = Math.max(0, gapMm);
  const p = Math.max(w, paperSizeMm);
  return Math.max(1, Math.floor((p + g + 0.001) / (w + g)));
}

export interface PaperLayoutValidation {
  valid: boolean;
  errors: string[];
  labelExceedsPaperWidth: boolean;
  labelExceedsPaperHeight: boolean;
  paddingExceedsLabel: boolean;
}

/**
 * Validate whether the Paper Size, Label Size, and Label Padding are physically consistent.
 */
export function validatePaperAndLabelLayout(
  doc: LabelDocument,
  overrides?: {
    paperWidthMm?: number;
    paperHeightMm?: number;
    margins?: Partial<PaperMargins>;
  },
): PaperLayoutValidation {
  const s = doc.settings;
  const rawPaperW = Number(overrides?.paperWidthMm ?? s.paperWidthMm ?? doc.width) || doc.width;
  const rawPaperH = Number(overrides?.paperHeightMm ?? s.paperHeightMm ?? doc.height) || doc.height;
  const mL = Math.max(0, Number(overrides?.margins?.left ?? s.marginLeftMm ?? 0) || 0);
  const mR = Math.max(0, Number(overrides?.margins?.right ?? s.marginRightMm ?? 0) || 0);
  const mT = Math.max(0, Number(overrides?.margins?.top ?? s.marginTopMm ?? 0) || 0);
  const mB = Math.max(0, Number(overrides?.margins?.bottom ?? s.marginBottomMm ?? 0) || 0);

  const errors: string[] = [];
  const labelExceedsPaperWidth = doc.width > rawPaperW + 0.01;
  const labelExceedsPaperHeight = doc.height > rawPaperH + 0.01;
  const paddingExceedsLabel = mL + mR >= doc.width || mT + mB >= doc.height;

  if (labelExceedsPaperWidth) {
    errors.push(`Label Width (${doc.width} mm) เกิน Paper Width (${rawPaperW} mm)`);
  }
  if (labelExceedsPaperHeight) {
    errors.push(`Label Height (${doc.height} mm) เกิน Paper Height (${rawPaperH} mm)`);
  }
  if (paddingExceedsLabel) {
    errors.push('ระยะ Padding (Top/Bottom/Left/Right) รวมกันเกินขนาดฉลาก');
  }

  return {
    valid: errors.length === 0,
    errors,
    labelExceedsPaperWidth,
    labelExceedsPaperHeight,
    paddingExceedsLabel,
  };
}

/**
 * Build a full-page/row LabelDocument where Paper is the outer container
 * (`paperWidthMm × paperHeightMm`), and each Label (`doc.width × doc.height`)
 * is a sub-unit tiled across `cols × rows` inside the Paper with `acrossGapMm`
 * between labels and `innerMargins` (top, bottom, left, right) inside each label.
 */
export function buildMultiAcrossDocument(
  doc: LabelDocument,
  overrides?: {
    paperWidthMm?: number;
    paperHeightMm?: number;
    acrossGapMm?: number;
    margins?: Partial<PaperMargins>;
  },
): MultiAcrossLayout {
  const s = doc.settings;
  const gap = Math.max(0, Number(overrides?.acrossGapMm ?? s.acrossGapMm ?? 2) || 0);
  const innerMargins: PaperMargins = {
    left: Math.max(0, Number(overrides?.margins?.left ?? s.marginLeftMm ?? 0) || 0),
    right: Math.max(0, Number(overrides?.margins?.right ?? s.marginRightMm ?? 0) || 0),
    top: Math.max(0, Number(overrides?.margins?.top ?? s.marginTopMm ?? 0) || 0),
    bottom: Math.max(0, Number(overrides?.margins?.bottom ?? s.marginBottomMm ?? 0) || 0),
  };

  const finalPaperW = Number(
    Math.max(doc.width, Number(overrides?.paperWidthMm ?? s.paperWidthMm ?? doc.width) || doc.width).toFixed(2),
  );
  const finalPaperH = Number(
    Math.max(doc.height, Number(overrides?.paperHeightMm ?? s.paperHeightMm ?? doc.height) || doc.height).toFixed(2),
  );

  const cols = computeLabelsAcross(doc.width, finalPaperW, gap);
  const rows = computeLabelsAcross(doc.height, finalPaperH, gap);
  const perPage = cols * rows;

  const usedWidthMm = Number((doc.width * cols + gap * (cols - 1)).toFixed(2));
  const usedHeightMm = Number((doc.height * rows + gap * (rows - 1)).toFixed(2));
  const leftOffsetMm = Number(Math.max(0, (finalPaperW - usedWidthMm) / 2).toFixed(2));
  const rightOffsetMm = Number(Math.max(0, finalPaperW - leftOffsetMm - usedWidthMm).toFixed(2));
  const topOffsetMm = Number(Math.max(0, (finalPaperH - usedHeightMm) / 2).toFixed(2));
  const bottomOffsetMm = Number(Math.max(0, finalPaperH - topOffsetMm - usedHeightMm).toFixed(2));

  if (cols === 1 && rows === 1 && finalPaperW <= doc.width && finalPaperH <= doc.height) {
    return {
      doc,
      cols: 1,
      rows: 1,
      perPage: 1,
      usedWidthMm: doc.width,
      usedHeightMm: doc.height,
      paperWidthMm: doc.width,
      paperHeightMm: doc.height,
      leftOffsetMm: 0,
      rightOffsetMm: 0,
      topOffsetMm: 0,
      bottomOffsetMm: 0,
      innerMargins,
    };
  }

  const stepX = doc.width + gap;
  const stepY = doc.height + gap;
  const objects = [];
  for (let row = 0; row < rows; row += 1) {
    const offsetY = Number((topOffsetMm + row * stepY).toFixed(2));
    for (let col = 0; col < cols; col += 1) {
      const offsetX = Number((leftOffsetMm + col * stepX).toFixed(2));
      for (const o of doc.objects) {
        objects.push({
          ...structuredClone(o),
          id: `${o.id}__r${row}_c${col}`,
          x: Number((o.x + offsetX).toFixed(2)),
          y: Number((o.y + offsetY).toFixed(2)),
        });
      }
    }
  }

  return {
    doc: {
      ...doc,
      width: finalPaperW,
      height: finalPaperH,
      objects,
    },
    cols,
    rows,
    perPage,
    usedWidthMm,
    usedHeightMm,
    paperWidthMm: finalPaperW,
    paperHeightMm: finalPaperH,
    leftOffsetMm,
    rightOffsetMm,
    topOffsetMm,
    bottomOffsetMm,
    innerMargins,
  };
}
