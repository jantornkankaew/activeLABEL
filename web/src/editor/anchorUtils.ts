import type { AnchorPoint, MeasurementUnit } from '../types';

export interface AnchorPointMeta {
  id: AnchorPoint;
  ax: 0 | 0.5 | 1;
  ay: 0 | 0.5 | 1;
  label: string;
}

export const ANCHOR_POINTS: AnchorPointMeta[] = [
  { id: 'top-left', ax: 0, ay: 0, label: 'Top Left' },
  { id: 'top-center', ax: 0.5, ay: 0, label: 'Top Center' },
  { id: 'top-right', ax: 1, ay: 0, label: 'Top Right' },
  { id: 'middle-left', ax: 0, ay: 0.5, label: 'Middle Left' },
  { id: 'center', ax: 0.5, ay: 0.5, label: 'Center' },
  { id: 'middle-right', ax: 1, ay: 0.5, label: 'Middle Right' },
  { id: 'bottom-left', ax: 0, ay: 1, label: 'Bottom Left' },
  { id: 'bottom-center', ax: 0.5, ay: 1, label: 'Bottom Center' },
  { id: 'bottom-right', ax: 1, ay: 1, label: 'Bottom Right' },
];

export function getAnchorMeta(anchor?: AnchorPoint): AnchorPointMeta {
  return ANCHOR_POINTS.find((a) => a.id === anchor) ?? ANCHOR_POINTS[0];
}

export function computeAutoHriFontMm(width: number, height: number, text: string): number {
  const len = Math.max(4, text.length);
  const byHeight = height * 0.3;
  const byWidthBalance = width * 0.12;
  const byTextFit = (width * 0.92) / (len * 0.6);
  return Number(Math.max(1.2, Math.min(12, byHeight, byWidthBalance, byTextFit)).toFixed(2));
}

export function unitFactorMm(unit: MeasurementUnit, dpi: number): number {
  const safeDpi = dpi || 203;
  switch (unit) {
    case 'cm':
      return 10;
    case 'inch':
      return 25.4;
    case 'dot':
      return 25.4 / safeDpi;
    case 'mm':
    default:
      return 1;
  }
}

export function fromMm(mm: number, unit: MeasurementUnit, dpi: number): number {
  const v = mm / unitFactorMm(unit, dpi);
  if (unit === 'dot') return Math.round(v);
  if (unit === 'inch') return Number(v.toFixed(3));
  return Number(v.toFixed(2));
}

export function toMm(val: number, unit: MeasurementUnit, dpi: number): number {
  return Number((val * unitFactorMm(unit, dpi)).toFixed(2));
}

export function unitStep(unit: MeasurementUnit): number {
  switch (unit) {
    case 'cm':
      return 0.1;
    case 'inch':
      return 0.05;
    case 'dot':
      return 1;
    case 'mm':
    default:
      return 0.5;
  }
}
