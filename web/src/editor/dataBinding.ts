import type { DataBinding, LabelDocument, LabelObject } from '../types';

export interface DataResolveContext {
  doc: LabelDocument;
  recordIndex?: number;
  row?: Record<string, string>;
  now?: Date;
}

export function normalizeDataBinding(obj: LabelObject): DataBinding {
  if (obj.dataBinding) {
    return obj.dataBinding;
  }
  return {
    sourceType: 'fixed',
    fixedValue: obj.content ?? '',
    prefix: '',
    suffix: '',
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  return Math.floor(diff / 86400000);
}

export function formatDateTimeValue(
  format = 'YYYY-MM-DD',
  offsetDays = 0,
  baseDate: Date = new Date(),
): string {
  const d = new Date(baseDate.getTime() + (Number(offsetDays) || 0) * 86400000);
  const yyyy = String(d.getFullYear());
  const yy = yyyy.slice(-2);
  const monthIdx = d.getMonth();
  const m = String(monthIdx + 1);
  const mm = pad2(monthIdx + 1);
  const day = String(d.getDate());
  const dd = pad2(d.getDate());
  const hour24 = d.getHours();
  const hh24 = pad2(hour24);
  const hour12 = hour24 % 12 || 12;
  const hh12 = pad2(hour12);
  const min = pad2(d.getMinutes());
  const ss = pad2(d.getSeconds());
  const week = isoWeekNumber(d);
  const ww = pad2(week);
  const ddd = String(dayOfYear(d)).padStart(3, '0');
  const ampm = hour24 >= 12 ? 'PM' : 'AM';

  const pattern = format === 'ISO' ? 'YYYY-MM-DDTHH:mm:ss' : (format || 'YYYY-MM-DD');

  return pattern.replace(
    /YYYY|YY|MMMM|MMM|MM|M|DDD|DD|D|HH|H|hh|mm|ss|WW|W|A/g,
    (token) => {
      switch (token) {
        case 'YYYY': return yyyy;
        case 'YY': return yy;
        case 'MMMM': return MONTHS_FULL[monthIdx];
        case 'MMM': return MONTHS_SHORT[monthIdx];
        case 'MM': return mm;
        case 'M': return m;
        case 'DDD': return ddd;
        case 'DD': return dd;
        case 'D': return day;
        case 'HH': return hh24;
        case 'H': return String(hour24);
        case 'hh': return hh12;
        case 'mm': return min;
        case 'ss': return ss;
        case 'WW': return ww;
        case 'W': return String(week);
        case 'A': return ampm;
        default: return token;
      }
    },
  );
}

export function formatSerialValue(binding: DataBinding, recordIndex = 0): string {
  const start = Number.isFinite(binding.serialStart) ? Number(binding.serialStart) : 1;
  const step = Number.isFinite(binding.serialStep) ? Number(binding.serialStep) : 1;
  const digits = Math.max(1, Math.min(16, Number(binding.serialDigits) || 4));
  const padChar = (binding.serialPadChar || '0').slice(0, 1) || '0';
  const current = Math.max(0, Math.round(start + recordIndex * step));

  if (binding.serialFormat === 'hex') {
    return current.toString(16).toUpperCase().padStart(digits, padChar);
  }
  if (binding.serialFormat === 'alpha') {
    // Letter prefix A..Z cycling every 10^(digits-1) or base-36 uppercase
    const numWidth = Math.max(1, digits - 1);
    const mod = Math.pow(10, numWidth);
    const letterIdx = Math.floor(current / mod) % 26;
    const letter = String.fromCharCode(65 + letterIdx);
    const numPart = String(current % mod).padStart(numWidth, padChar);
    return `${letter}${numPart}`;
  }
  return String(current).padStart(digits, padChar);
}

function computeEan13CheckDigit(digits12: string): string {
  const clean = digits12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(clean[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${clean}${check}`;
}

export function evaluateFunctionValue(
  binding: DataBinding,
  ctx: DataResolveContext,
): string {
  const rawInput = binding.functionInput ?? '';
  // Resolve {{varName}} placeholders if present in functionInput
  const expanded = rawInput.replace(/\{\{([^}]+)\}\}/g, (_, key: string) => {
    const k = key.trim();
    if (ctx.row && ctx.row[k] !== undefined) return ctx.row[k];
    const v = ctx.doc.variables?.find((item) => item.name === k);
    return v?.value ?? '';
  });

  switch (binding.functionExpr ?? 'upper') {
    case 'lower':
      return expanded.toLowerCase();
    case 'trim':
      return expanded.trim();
    case 'ean_checkdigit':
      return computeEan13CheckDigit(expanded || '885000000001');
    case 'concat_size':
      return `${ctx.doc.width}x${ctx.doc.height}mm`;
    case 'uuid_short': {
      const idx = (ctx.recordIndex ?? 0) + 1;
      const base = (ctx.doc.id || 'AL').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'AL01';
      return `${base}${idx.toString(36).toUpperCase().padStart(4, '0')}`;
    }
    case 'upper':
    default:
      return expanded.toUpperCase();
  }
}

export function resolveDataBinding(
  binding: DataBinding,
  ctx: DataResolveContext,
): string {
  const prefix = binding.prefix ?? '';
  const suffix = binding.suffix ?? '';
  let core = '';

  switch (binding.sourceType) {
    case 'datasource': {
      const field = (binding.fieldName ?? '').trim();
      const idx = Math.max(0, ctx.recordIndex ?? 0);
      const ds =
        (binding.dataSourceId
          ? ctx.doc.dataSources?.find((d) => d.id === binding.dataSourceId)
          : undefined) ?? ctx.doc.dataSources?.[0];
      const dsRow = ds?.rows?.[idx];
      const activeRow = ctx.row ?? dsRow;
      const rowVal = field && activeRow ? activeRow[field] : undefined;
      const varVal = field
        ? ctx.doc.variables?.find((v) => v.name === field)?.value
        : undefined;
      core = rowVal ?? varVal ?? binding.fallbackValue ?? (field ? `[${field}]` : '');
      break;
    }
    case 'datetime':
      core = formatDateTimeValue(binding.dateFormat, binding.offsetDays, ctx.now);
      break;
    case 'serialize':
      core = formatSerialValue(binding, ctx.recordIndex ?? 0);
      break;
    case 'function':
      core = evaluateFunctionValue(binding, ctx);
      break;
    case 'fixed':
    default:
      core = binding.fixedValue ?? '';
      break;
  }

  return `${prefix}${core}${suffix}`;
}

export function resolveObjectContent(
  obj: LabelObject,
  ctx: DataResolveContext,
): string {
  if (!obj.dataBinding) {
    return obj.content;
  }
  return resolveDataBinding(obj.dataBinding, ctx);
}
