export type SymbolCategory = 'shipping' | 'safety' | 'compliance' | 'care' | 'retail';

export interface LabelSymbol {
  id: string;
  name: string;
  category: SymbolCategory;
  svg: string;
}

function wrapSvg(body: string, viewBox = '0 0 24 24'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="#202124" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

function textBadgeSvg(text: string, sub?: string): string {
  if (sub) {
    return wrapSvg(
      `<rect x="2" y="4" width="20" height="16" rx="2"/><text x="12" y="13" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" font-weight="700" fill="#202124" stroke="none">${text}</text><text x="12" y="18" text-anchor="middle" font-family="Arial,sans-serif" font-size="4.5" font-weight="600" fill="#202124" stroke="none">${sub}</text>`,
    );
  }
  return wrapSvg(
    `<rect x="2" y="5" width="20" height="14" rx="2"/><text x="12" y="14.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="7.5" font-weight="700" fill="#202124" stroke="none">${text}</text>`,
  );
}

export function symbolToDataUrl(svg: string): string {
  const encoded = btoa(unescape(encodeURIComponent(svg)));
  return `data:image/svg+xml;base64,${encoded}`;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Official Thai Industrial Standards Institute (TISI / สมอ. / มอก.) emblem.
 * Exact 6-part vector paths from Wikimedia Commons (ไฟล์:มอก.svg).
 */
export function buildThaiTisSvg(): string {
  const paths = [
    'M1170 3510c-2,-1 -3,-2 -4,-3 -54,-53 -107,-106 -160,-159 -14,-14 -27,-28 -41,-42 -8,-7 -8,-7 1,-13 7,-4 14,-8 20,-13 13,-10 24,-20 33,-33 6,-10 12,-21 15,-32 3,-8 7,-15 7,-24 0,-2 1,-4 1,-7 1,-7 3,-14 3,-21 1,-9 0,-17 0,-26 0,-550 0,-1099 0,-1649 0,-5 0,-11 0,-16 0,-5 -1,-9 -3,-14 -1,-6 -3,-12 -5,-18 -5,-14 -12,-26 -22,-37 -8,-9 -17,-17 -26,-25 -8,-6 -17,-11 -26,-16 -2,-1 -4,-3 -7,-5 2,-2 3,-4 4,-5 68,-68 135,-135 202,-202 0,0 1,-1 1,-1 5,-4 6,-4 10,0 9,8 17,17 26,26 56,56 112,112 168,168 3,3 6,5 9,9 -4,2 -7,4 -10,6 -6,3 -13,5 -18,9 -7,4 -14,9 -21,14 -7,5 -14,11 -19,18 -7,9 -14,18 -18,29 -2,5 -6,10 -7,15 -2,10 -7,20 -7,31 0,161 0,322 0,484 0,100 0,201 0,301 0,112 0,223 1,335 0,49 0,98 0,148 0,135 0,271 0,407 0,4 1,8 1,13 1,8 2,17 3,26 1,4 2,8 3,12 0,3 1,5 1,7 1,4 2,8 3,12 2,5 4,10 6,15 9,22 22,41 42,54 9,5 18,9 27,13 2,1 4,1 7,2 3,1 4,3 2,6 -1,2 -3,3 -5,5 -49,49 -99,99 -148,148 -15,14 -29,29 -44,44 -1,1 -3,2 -5,4z',
    'M2029 2221c5,0 10,-2 14,-3 3,0 5,0 7,-1 4,-1 7,-1 9,-2 6,-2 11,-4 17,-7 17,-7 31,-18 42,-33 7,-10 12,-20 16,-30 3,-7 5,-14 6,-21 2,-4 4,-5 7,-2 5,4 10,9 14,14 60,59 120,119 179,179 5,5 5,6 0,11 -39,39 -77,78 -116,117l-680 677c-39,39 -78,78 -117,117 -3,2 -5,5 -8,8 -3,3 -6,3 -10,1 -6,-2 -12,-4 -17,-7 -11,-5 -19,-12 -26,-21 -7,-8 -12,-17 -16,-27 -4,-10 -6,-21 -6,-32 1,-6 0,-12 0,-18 0,-76 0,-152 0,-228 0,-1 0,-1 0,-1 0,-10 1,-10 10,-6 6,3 12,7 20,6 1,0 1,0 2,0 13,5 24,0 33,-8l357 -356c10,-12 16,-25 15,-41 0,-8 -3,-14 -6,-20 -6,-12 -15,-20 -27,-26 -13,-6 -26,-8 -40,-8 -117,0 -235,0 -352,0 -1,0 -2,0 -2,0 -9,0 -10,-1 -10,-9 0,-71 0,-142 0,-213 0,-2 0,-3 1,-5 0,-2 1,-4 4,-4 2,0 5,0 7,0l673 -1z',
    'M1695 2150c2,-1 5,-3 7,-4 9,-6 17,-13 23,-23 5,-10 8,-21 6,-32 -1,-5 -3,-10 -5,-15 -5,-8 -9,-16 -16,-23 -98,-98 -196,-196 -295,-294 -8,-8 -18,-13 -28,-18 -2,-1 -4,-1 -6,-1 -5,0 -9,0 -13,0 -6,0 -11,0 -16,3 -5,3 -7,1 -8,-5 0,-3 0,-6 0,-9 0,-77 0,-154 1,-231 0,-9 -1,-18 0,-26 1,-10 6,-18 10,-26 8,-16 22,-27 38,-36 9,-5 19,-7 29,-8 3,0 5,1 8,2 2,1 3,3 5,5 30,30 60,61 91,92 23,23 45,45 68,68 29,29 58,58 87,88 45,45 90,89 135,134 45,46 90,91 135,137 44,44 88,89 133,134 4,4 6,8 6,14 0,11 -4,21 -8,31 -4,12 -13,22 -23,29 -4,3 -10,6 -15,8 -19,7 -38,9 -58,9 -94,0 -189,0 -284,0 -2,0 -5,1 -7,-3z',
    'M188 2137c2,6 4,11 6,16 7,17 18,30 32,40 10,7 19,13 30,18 7,2 14,4 22,6 0,0 2,0 2,1 10,4 20,3 30,3 219,0 439,0 659,0 12,0 12,0 12,12 0,69 0,137 0,205 0,13 0,13 -13,13 -215,0 -430,0 -645,0 -10,0 -20,1 -31,2 -3,0 -6,2 -10,2 -1,1 -2,2 -4,2 -15,2 -28,8 -41,17 -10,6 -19,15 -24,26 -3,4 -5,9 -8,14 -1,2 -1,4 -1,7 -1,2 -1,4 -2,7 -2,2 -4,2 -6,1 -1,-1 -2,-2 -3,-3 -64,-64 -129,-129 -193,-193 -1,-1 -3,-3 -5,-5 63,-63 126,-125 188,-187 1,-1 3,-2 5,-4z',
    'M610 2152c-4,1 -7,1 -10,1 -31,0 -62,0 -93,0 -57,0 -113,0 -170,0 -10,0 -20,-2 -30,-3 -1,-1 -3,-1 -5,-1 -18,-2 -30,-13 -38,-28 -3,-7 -6,-15 -9,-22 -2,-7 -3,-13 -5,-20 -1,-4 0,-7 3,-10 8,-8 16,-16 24,-24l626 -626c7,-7 12,-7 21,-4 9,3 17,6 24,11 12,8 19,18 24,29 3,7 6,15 8,22 1,3 1,5 1,8 0,85 0,171 0,256 0,8 -1,9 -9,7 -9,-2 -18,-2 -27,0 -9,2 -16,8 -23,14l-323 330c-17,18 5,53 11,60z',
    'M980 2899c0,3 1,6 1,8 0,89 0,179 0,268 0,4 -1,9 -3,13 -2,6 -3,12 -6,18 -7,16 -18,29 -33,38 -4,2 -9,5 -13,7 -7,3 -15,1 -20,-4 -65,-65 -130,-130 -195,-195 -42,-42 -83,-83 -124,-125 -46,-47 -92,-93 -138,-140 -52,-52 -103,-104 -155,-156 -13,-13 -25,-25 -38,-38 -5,-5 -8,-10 -7,-16 1,-6 0,-11 1,-16 2,-9 5,-16 11,-23 8,-9 18,-16 31,-17 0,0 0,0 1,0 11,-6 23,-4 35,-4 47,1 94,0 141,0 46,0 92,0 138,0 4,0 7,0 10,0 4,0 5,2 4,5 -1,1 -1,2 -2,3 -3,6 -7,12 -10,18 0,2 -1,4 -1,6 0,5 0,10 0,15 0,8 4,15 8,21 13,19 29,35 45,51 75,74 150,149 225,224 11,12 23,24 35,35 10,10 23,14 37,11 7,-1 14,-4 22,-7z',
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 1145 2348 2363">${paths.map((d) => `<path fill="#111827" d="${d}"/>`).join('')}</svg>`;
}

export function buildThaiFdaSvg(fdaNumber: string): string {
  const safeNum = fdaNumber.slice(0, 24);
  const escaped = escapeXmlAttr(safeNum);
  const len = Math.max(10, safeNum.length);
  const fontSize = Number(Math.min(5.3, (52 / (len * 0.56))).toFixed(2));
  const textNode = safeNum.trim()
    ? `<text x="53" y="13.2" text-anchor="middle" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="600" fill="#202124" stroke="none">${escaped}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 92 22" data-fda-number="${escaped}" fill="none" stroke="#202124" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="34,3 88,3 72,19 18,19" fill="none" stroke="#202124" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 3h23M4 3l3.5 3.5M18 3v16M18 19l-7-7h4.5M18 12h4.5" fill="none" stroke="#202124" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>${textNode}</svg>`;
}

export function extractThaiFdaNumber(dataUrl: string): string | null {
  if (!dataUrl.startsWith('data:image/svg+xml;base64,')) return null;
  try {
    const b64 = dataUrl.slice('data:image/svg+xml;base64,'.length);
    const svg = decodeURIComponent(escape(atob(b64)));
    const m = svg.match(/data-fda-number="([^"]*)"/);
    if (!m) return null;
    return m[1]
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  } catch {
    return null;
  }
}

export type ThaiGdaStyle = 'canister' | 'pill' | 'pill-split' | 'compact-bar';

export const THAI_GDA_STYLES: { value: ThaiGdaStyle; label: string }[] = [
  { value: 'canister', label: 'กระป๋อง อย. (ของจริง)' },
  { value: 'pill', label: 'แคปซูล (2 ส่วน)' },
  { value: 'pill-split', label: 'แคปซูล (3 ส่วน)' },
  { value: 'compact-bar', label: 'ตารางกะทัดรัด' },
];

export interface ThaiGdaValues {
  style?: ThaiGdaStyle;
  servingUnit?: string;
  splitTimes?: number;
  energyKcal: number;
  sugarG: number;
  fatG: number;
  sodiumMg: number;
  energyPct?: number;
  sugarPct?: number;
  fatPct?: number;
  sodiumPct?: number;
}

export const DEFAULT_THAI_GDA: ThaiGdaValues = {
  style: 'canister',
  servingUnit: 'ซอง',
  splitTimes: 2,
  energyKcal: 160,
  sugarG: 14,
  fatG: 7,
  sodiumMg: 180,
};

export function extractThaiGdaValues(dataUrl: string): ThaiGdaValues | null {
  if (!dataUrl.startsWith('data:image/svg+xml;base64,')) return null;
  try {
    const b64 = dataUrl.slice('data:image/svg+xml;base64,'.length);
    const svg = decodeURIComponent(escape(atob(b64)));
    const m = svg.match(/data-gda-json="([^"]*)"/);
    if (!m) return null;
    const raw = m[1]
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    const parsed = JSON.parse(raw) as ThaiGdaValues;
    return {
      style: parsed.style || 'canister',
      servingUnit: parsed.servingUnit || 'ซอง',
      splitTimes: parsed.splitTimes || 1,
      energyKcal: Number(parsed.energyKcal) || 0,
      sugarG: Number(parsed.sugarG) || 0,
      fatG: Number(parsed.fatG) || 0,
      sodiumMg: Number(parsed.sodiumMg) || 0,
      ...(typeof parsed.energyPct === 'number' ? { energyPct: parsed.energyPct } : {}),
      ...(typeof parsed.sugarPct === 'number' ? { sugarPct: parsed.sugarPct } : {}),
      ...(typeof parsed.fatPct === 'number' ? { fatPct: parsed.fatPct } : {}),
      ...(typeof parsed.sodiumPct === 'number' ? { sodiumPct: parsed.sodiumPct } : {}),
    };
  } catch {
    return null;
  }
}

let _measureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (_measureCtx !== undefined) return _measureCtx;
  if (typeof document === 'undefined') {
    _measureCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  _measureCtx = canvas.getContext('2d');
  return _measureCtx;
}

function fitSvgTextSize(
  text: string,
  fontFamily: string,
  fontWeight: number,
  baseSize: number,
  maxWidth: number,
  maxAscent?: number,
): number {
  const ctx = getMeasureCtx();
  if (!ctx) {
    const estWidth = Math.max(1, text.length) * baseSize * 0.52;
    return estWidth > maxWidth ? Math.max(3, Number((baseSize * (maxWidth / estWidth)).toFixed(2))) : baseSize;
  }
  ctx.font = `${fontWeight} ${baseSize}px ${fontFamily}`;
  const m = ctx.measureText(text);
  let size = baseSize;
  if (m.width > maxWidth && m.width > 0) {
    size = size * (maxWidth / m.width);
  }
  if (maxAscent && m.actualBoundingBoxAscent > 0) {
    const scaledAscent = m.actualBoundingBoxAscent * (size / baseSize);
    if (scaledAscent > maxAscent) {
      size = size * (maxAscent / scaledAscent);
    }
  }
  return Math.max(2.8, Number(size.toFixed(2)));
}

/**
 * Builds the inner SVG markup for the Thai FDA GDA ("หวาน มัน เค็ม") 4-column
 * nutrition summary (viewBox 0 0 176 88). Used directly by native SVG renderers
 * (LabelCanvas / LabelSvgRenderer) as well as thumbnail data URLs.
 */
export function buildThaiGdaInnerSvg(values: ThaiGdaValues, fontName?: string): string {
  const style: ThaiGdaStyle = values.style || 'canister';
  const servingUnit = values.servingUnit || 'ซอง';
  const splitTimes = values.splitTimes && values.splitTimes > 1 ? values.splitTimes : 1;
  const unit = escapeXmlAttr(servingUnit);
  const hasSplit = splitTimes > 1;
  const pct = (val: number, max: number, override?: number) =>
    `*${typeof override === 'number' && Number.isFinite(override) ? Math.max(0, Math.round(override)) : Math.round((val / max) * 100)}%`;

  const cols = [
    { label: 'พลังงาน', val: String(values.energyKcal), unit: 'กิโลแคลอรี', pct: pct(values.energyKcal, 2000, values.energyPct), x: 2 },
    { label: 'น้ำตาล', val: String(values.sugarG), unit: 'กรัม', pct: pct(values.sugarG, 65, values.sugarPct), x: 46 },
    { label: 'ไขมัน', val: String(values.fatG), unit: 'กรัม', pct: pct(values.fatG, 65, values.fatPct), x: 90 },
    { label: 'โซเดียม', val: String(values.sodiumMg), unit: 'มิลลิกรัม', pct: pct(values.sodiumMg, 2000, values.sodiumPct), x: 134 },
  ];

  const safeFont = escapeXmlAttr((fontName || 'Noto Sans Thai').replace(/['"]/g, '').trim() || 'Noto Sans Thai');
  const fontFamily = `${safeFont}, Noto Sans Thai, Noto Sans, Arial, sans-serif`;
  const hdrLine1Text = `คุณค่าทางโภชนาการต่อ 1 ${servingUnit}`;
  const hdrLine2Text = `ควรแบ่งกิน ${splitTimes} ครั้ง`;
  const hdr1Size = fitSvgTextSize(hdrLine1Text, fontFamily, 600, hasSplit ? 8.8 : 9.4, 174);
  const hdr2Size = fitSvgTextSize(hdrLine2Text, fontFamily, 500, 8.2, 174);
  const header = hasSplit
    ? `<text x="88" y="7.4" text-anchor="middle" font-family="${fontFamily}" font-size="${hdr1Size}" font-weight="600" fill="#111827">คุณค่าทางโภชนาการต่อ 1 ${unit}</text>` +
      `<text x="88" y="16" text-anchor="middle" font-family="${fontFamily}" font-size="${hdr2Size}" font-weight="500" fill="#111827">${hdrLine2Text}</text>`
    : `<text x="88" y="14" text-anchor="middle" font-family="${fontFamily}" font-size="${hdr1Size}" font-weight="600" fill="#111827">คุณค่าทางโภชนาการต่อ 1 ${unit}</text>`;

  // Uniform font sizes across all 4 columns (ample lid clearance so น้ำตาล doesn't shrink)
  const uniformLidFs = Math.min(
    ...cols.map((c) => fitSvgTextSize(c.label, fontFamily, 600, 7.4, 37, 8.8)),
  );
  const uniformValFs = Math.min(
    ...cols.map((c) => fitSvgTextSize(c.val, fontFamily, 700, 15.0, 39)),
  );
  const uniformUnitFs = Math.min(
    ...cols.map((c) => fitSvgTextSize(c.unit, fontFamily, 500, 7.4, 39.5)),
  );
  const uniformPctFs = Math.min(
    ...cols.map((c) => fitSvgTextSize(c.pct, fontFamily, 600, 10.6, 36)),
  );

  const canisters = cols
    .map((c, idx) => {
      const cx = c.x + 20;
      if (style === 'canister') {
        const x0 = 2 + idx * 43;
        const x1 = x0 + 43;
        const cxCan = x0 + 21.5;
        const canBody = `M${x0} 31 A21.5 12.2 0 0 1 ${x1} 31 L${x1} 67.5 A21.5 9 0 0 1 ${x0} 67.5 Z`;
        return [
          `<path d="${canBody}" fill="#ffffff" stroke="#111827" stroke-width="1.05" stroke-linejoin="round"/>`,
          `<line x1="${x0}" y1="31" x2="${x1}" y2="31" stroke="#111827" stroke-width="1"/>`,
          `<ellipse cx="${cxCan}" cy="67.5" rx="21.5" ry="9" fill="#ffffff" stroke="#111827" stroke-width="1.05"/>`,
          `<text x="${cxCan}" y="28.4" text-anchor="middle" font-family="${fontFamily}" font-size="${uniformLidFs}" font-weight="600" fill="#111827">${c.label}</text>`,
          `<text x="${cxCan}" y="46.2" text-anchor="middle" font-family="${fontFamily}" font-size="${uniformValFs}" font-weight="700" fill="#111827">${c.val}</text>`,
          `<text x="${cxCan}" y="55.2" text-anchor="middle" font-family="${fontFamily}" font-size="${uniformUnitFs}" font-weight="500" fill="#111827">${c.unit}</text>`,
          `<text x="${cxCan}" y="70.6" text-anchor="middle" font-family="${fontFamily}" font-size="${uniformPctFs}" font-weight="600" fill="#111827">${c.pct}</text>`,
        ].join('');
      }
      const lblFs = uniformLidFs;
      const valFs = uniformValFs;
      const unitFs = uniformUnitFs;
      const pctFs = uniformPctFs;
      if (style === 'pill-split') {
        return [
          `<rect x="${c.x}" y="19" width="40" height="58" rx="20" fill="#ffffff" stroke="#111827" stroke-width="1.15"/>`,
          `<line x1="${c.x + 2.5}" y1="32.5" x2="${c.x + 37.5}" y2="32.5" stroke="#111827" stroke-width="0.95"/>`,
          `<line x1="${c.x + 0.5}" y1="58" x2="${c.x + 39.5}" y2="58" stroke="#111827" stroke-width="1"/>`,
          `<text x="${cx}" y="29" text-anchor="middle" font-family="${fontFamily}" font-size="${lblFs}" font-weight="600" fill="#111827">${c.label}</text>`,
          `<text x="${cx}" y="45.5" text-anchor="middle" font-family="${fontFamily}" font-size="${valFs}" font-weight="700" fill="#111827">${c.val}</text>`,
          `<text x="${cx}" y="54.2" text-anchor="middle" font-family="${fontFamily}" font-size="${unitFs}" font-weight="500" fill="#111827">${c.unit}</text>`,
          `<text x="${cx}" y="70.2" text-anchor="middle" font-family="${fontFamily}" font-size="${pctFs}" font-weight="600" fill="#111827">${c.pct}</text>`,
        ].join('');
      }
      if (style === 'compact-bar') {
        return [
          `<rect x="${c.x}" y="20" width="40" height="56" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.1"/>`,
          `<rect x="${c.x}" y="20" width="40" height="12.5" rx="2" fill="#111827"/>`,
          `<line x1="${c.x}" y1="58" x2="${c.x + 40}" y2="58" stroke="#111827" stroke-width="0.95"/>`,
          `<text x="${cx}" y="29" text-anchor="middle" font-family="${fontFamily}" font-size="${lblFs}" font-weight="600" fill="#ffffff">${c.label}</text>`,
          `<text x="${cx}" y="45.5" text-anchor="middle" font-family="${fontFamily}" font-size="${valFs}" font-weight="700" fill="#111827">${c.val}</text>`,
          `<text x="${cx}" y="54.2" text-anchor="middle" font-family="${fontFamily}" font-size="${unitFs}" font-weight="500" fill="#111827">${c.unit}</text>`,
          `<text x="${cx}" y="70" text-anchor="middle" font-family="${fontFamily}" font-size="${pctFs}" font-weight="600" fill="#111827">${c.pct}</text>`,
        ].join('');
      }
      return [
        `<rect x="${c.x}" y="19" width="40" height="58" rx="20" fill="#ffffff" stroke="#111827" stroke-width="1.15"/>`,
        `<line x1="${c.x + 0.5}" y1="58" x2="${c.x + 39.5}" y2="58" stroke="#111827" stroke-width="1"/>`,
        `<text x="${cx}" y="31" text-anchor="middle" font-family="${fontFamily}" font-size="${lblFs}" font-weight="600" fill="#111827">${c.label}</text>`,
        `<text x="${cx}" y="45" text-anchor="middle" font-family="${fontFamily}" font-size="${valFs}" font-weight="700" fill="#111827">${c.val}</text>`,
        `<text x="${cx}" y="54" text-anchor="middle" font-family="${fontFamily}" font-size="${unitFs}" font-weight="500" fill="#111827">${c.unit}</text>`,
        `<text x="${cx}" y="70.2" text-anchor="middle" font-family="${fontFamily}" font-size="${pctFs}" font-weight="600" fill="#111827">${c.pct}</text>`,
      ].join('');
    })
    .join('');

  const footText = '*คิดเป็นร้อยละของปริมาณสูงสุดที่บริโภคได้ต่อวัน';
  const footFs = fitSvgTextSize(footText, fontFamily, 500, 7.6, 174);

  return (
    header +
    canisters +
    `<text x="88" y="85" text-anchor="middle" font-family="${fontFamily}" font-size="${footFs}" font-weight="500" fill="#111827">${footText}</text>`
  );
}

export function buildThaiGdaSvg(values: ThaiGdaValues): string {
  const style: ThaiGdaStyle = values.style || 'canister';
  const servingUnit = values.servingUnit || 'ซอง';
  const splitTimes = values.splitTimes && values.splitTimes > 1 ? values.splitTimes : 1;
  const payload = escapeXmlAttr(
    JSON.stringify({
      style,
      servingUnit,
      splitTimes,
      energyKcal: values.energyKcal,
      sugarG: values.sugarG,
      fatG: values.fatG,
      sodiumMg: values.sodiumMg,
      ...(typeof values.energyPct === 'number' ? { energyPct: values.energyPct } : {}),
      ...(typeof values.sugarPct === 'number' ? { sugarPct: values.sugarPct } : {}),
      ...(typeof values.fatPct === 'number' ? { fatPct: values.fatPct } : {}),
      ...(typeof values.sodiumPct === 'number' ? { sodiumPct: values.sodiumPct } : {}),
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 176 88" data-gda-json="${payload}">${buildThaiGdaInnerSvg(values)}</svg>`;
}

export const LABEL_SYMBOLS: LabelSymbol[] = [
  {
    id: 'thai-tis',
    name: 'Thai TIS (สมอ. / มอก.)',
    category: 'compliance',
    svg: buildThaiTisSvg(),
  },
  {
    id: 'thai-gda-canister',
    name: 'GDA กระป๋อง อย. (ของจริง)',
    category: 'compliance',
    svg: buildThaiGdaSvg({ style: 'canister', servingUnit: 'ซอง', splitTimes: 2, energyKcal: 160, sugarG: 14, fatG: 7, sodiumMg: 180 }),
  },
  {
    id: 'thai-gda-pill',
    name: 'GDA แคปซูล (2 ส่วน)',
    category: 'compliance',
    svg: buildThaiGdaSvg({ style: 'pill', servingUnit: 'ซอง', splitTimes: 2, energyKcal: 160, sugarG: 14, fatG: 7, sodiumMg: 180 }),
  },
  {
    id: 'thai-gda-pill-split',
    name: 'GDA แคปซูล (3 ส่วน)',
    category: 'compliance',
    svg: buildThaiGdaSvg({ style: 'pill-split', servingUnit: 'ซอง', splitTimes: 2, energyKcal: 160, sugarG: 14, fatG: 7, sodiumMg: 180 }),
  },
  {
    id: 'thai-gda-compact',
    name: 'GDA ตารางกะทัดรัด',
    category: 'compliance',
    svg: buildThaiGdaSvg({ style: 'compact-bar', servingUnit: 'ซอง', splitTimes: 2, energyKcal: 160, sugarG: 14, fatG: 7, sodiumMg: 180 }),
  },
  // 1. Shipping & Logistics (ISO 780)
  {
    id: 'fragile',
    name: 'Fragile (ระวังแตก)',
    category: 'shipping',
    svg: wrapSvg('<path d="M8 2h8l1 5a5 5 0 0 1-10 0L8 2z"/><path d="M12 12v8"/><path d="M8 20h8"/><path d="m11 5 2 2-1.5 1.5"/>'),
  },
  {
    id: 'keep-dry',
    name: 'Keep Dry (ห้ามเปียก)',
    category: 'shipping',
    svg: wrapSvg('<path d="M12 3a8 8 0 0 0-8 8h16a8 8 0 0 0-8-8z"/><path d="M12 11v7a2 2 0 0 1-4 0"/><path d="M6 2v1M12 1v2M18 2v1"/>'),
  },
  {
    id: 'this-way-up',
    name: 'This Way Up (ด้านนี้ขึ้น)',
    category: 'shipping',
    svg: wrapSvg('<path d="M7 16V4m0 0-3 3m3-3 3 3"/><path d="M17 16V4m0 0-3 3m3-3 3 3"/><path d="M4 20h16"/>'),
  },
  {
    id: 'keep-cold',
    name: 'Keep Frozen / Cold (แช่เย็น)',
    category: 'shipping',
    svg: wrapSvg('<path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93 4.93 19.07"/>'),
  },
  {
    id: 'no-sun',
    name: 'Keep Away From Heat (ห้ามโดนแดด)',
    category: 'shipping',
    svg: wrapSvg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),
  },
  {
    id: 'do-not-stack',
    name: 'Do Not Stack (ห้ามวางซ้อน)',
    category: 'shipping',
    svg: wrapSvg('<rect x="6" y="14" width="12" height="6"/><rect x="6" y="4" width="12" height="6" stroke-dasharray="2 2"/><path d="m4 4 16 16"/>'),
  },
  {
    id: 'stack-limit',
    name: 'Max Stack (จำกัดชั้นซ้อน)',
    category: 'shipping',
    svg: wrapSvg('<rect x="5" y="15" width="14" height="5"/><rect x="5" y="9" width="14" height="5"/><text x="12" y="7" text-anchor="middle" font-family="Arial,sans-serif" font-size="6" font-weight="700" fill="#202124" stroke="none">MAX 5</text>'),
  },
  {
    id: 'no-hooks',
    name: 'Use No Hooks (ห้ามใช้ตะขอ)',
    category: 'shipping',
    svg: wrapSvg('<path d="M12 3v8a3 3 0 1 1-3-3"/><path d="m4 4 16 16"/>'),
  },
  {
    id: 'handle-care',
    name: 'Handle With Care (ยกอย่างระวัง)',
    category: 'shipping',
    svg: wrapSvg('<rect x="7" y="4" width="10" height="8" rx="1"/><path d="M4 14c1 3 3 5 8 5s7-2 8-5"/>'),
  },
  {
    id: 'no-forklift',
    name: 'No Forklift (ห้ามใช้รถยก)',
    category: 'shipping',
    svg: wrapSvg('<rect x="4" y="11" width="10" height="6"/><path d="M14 15h6M16 9v8"/><circle cx="7" cy="19" r="1.5"/><circle cx="12" cy="19" r="1.5"/><path d="m3 3 18 18"/>'),
  },
  {
    id: 'center-gravity',
    name: 'Center of Gravity (จุดศูนย์ถ่วง)',
    category: 'shipping',
    svg: wrapSvg('<circle cx="12" cy="12" r="7"/><path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="2" fill="#202124"/>'),
  },
  {
    id: 'parcel-box',
    name: 'Parcel Box (พัสดุ)',
    category: 'shipping',
    svg: wrapSvg('<path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>'),
  },
  {
    id: 'truck',
    name: 'Delivery Truck (รถขนส่ง)',
    category: 'shipping',
    svg: wrapSvg('<rect x="2" y="6" width="13" height="10" rx="1"/><path d="M15 9h4l3 3v4h-7V9z"/><circle cx="6.5" cy="18" r="2"/><circle cx="18.5" cy="18" r="2"/>'),
  },
  {
    id: 'warehouse',
    name: 'Warehouse (คลังสินค้า)',
    category: 'shipping',
    svg: wrapSvg('<path d="M3 21V9l9-6 9 6v12"/><path d="M8 21v-8h8v8"/><path d="M11 17h2"/>'),
  },

  // 2. Safety, Hazard & GHS
  {
    id: 'warning',
    name: 'Warning (คำเตือน)',
    category: 'safety',
    svg: wrapSvg('<path d="m10.29 3.86-8.48 14.14A2 2 0 0 0 3.53 21h16.94a2 2 0 0 0 1.72-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  },
  {
    id: 'flammable',
    name: 'Flammable (ไวไฟ)',
    category: 'safety',
    svg: wrapSvg('<path d="M12 2 22 12 12 22 2 12Z"/><path d="M12 7c2 2.5 3 4.5 1.5 7a2.5 2.5 0 0 1-3 0C9 12 10 9.5 12 7z"/>'),
  },
  {
    id: 'high-voltage',
    name: 'High Voltage (ไฟฟ้าแรงสูง)',
    category: 'safety',
    svg: wrapSvg('<path d="m12 3 9 16H3Z"/><path d="m13 9-3 4h4l-2 4"/>'),
  },
  {
    id: 'toxic',
    name: 'Toxic / Poison (สารพิษ)',
    category: 'safety',
    svg: wrapSvg('<path d="M12 2 22 12 12 22 2 12Z"/><circle cx="12" cy="10" r="3"/><path d="M9.5 15h5M10 17h4"/>'),
  },
  {
    id: 'corrosive',
    name: 'Corrosive (กัดกร่อน)',
    category: 'safety',
    svg: wrapSvg('<path d="M12 2 22 12 12 22 2 12Z"/><path d="M8 9h3v4H8zM13 13h4v2h-4z"/><path d="M9.5 13v2"/>'),
  },
  {
    id: 'biohazard',
    name: 'Biohazard (ชีวภาพ)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="8" r="3"/><circle cx="8.5" cy="14" r="3"/><circle cx="15.5" cy="14" r="3"/><circle cx="12" cy="12" r="1.5"/>'),
  },
  {
    id: 'no-flame',
    name: 'No Open Flame (ห้ามจุดไฟ)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7c1.5 2 2 3.5 1 5.5a2 2 0 0 1-2 0C10 10.5 10.5 9 12 7z"/><path d="m5.5 5.5 13 13"/>'),
  },
  {
    id: 'keep-from-children',
    name: 'Keep From Children (พ้นมือเด็ก)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="8.5" r="1.8"/><path d="M9 17v-4l3-1.5 3 1.5v4"/><path d="m5.5 5.5 13 13"/>'),
  },
  {
    id: 'ppe-glasses',
    name: 'Wear Eye Protection (สวมแว่นนิรภัย)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><rect x="6" y="10" width="5" height="4" rx="1"/><rect x="13" y="10" width="5" height="4" rx="1"/><path d="M11 12h2"/>'),
  },
  {
    id: 'pressure',
    name: 'Pressurized (ภาชนะอัดความดัน)',
    category: 'safety',
    svg: wrapSvg('<path d="M12 2 22 12 12 22 2 12Z"/><rect x="7" y="10" width="10" height="4" rx="2"/>'),
  },

  // 3. Compliance, Eco & Regulatory
  {
    id: 'recycle',
    name: 'Recycle (รีไซเคิล)',
    category: 'compliance',
    svg: wrapSvg('<path d="M7 19H4.815a1.83 1.83 0 0 1-1.57-.881 1.785 1.785 0 0 1-.004-1.784L7.196 9.5"/><path d="M11 19h8.203a1.83 1.83 0 0 0 1.556-.89 1.784 1.784 0 0 0 0-1.775l-1.226-2.12"/><path d="m14 16-3 3 3 3"/><path d="M8.293 13.596 7.196 9.5 3.1 10.598"/><path d="m9.344 5.811 1.093-1.892A1.83 1.83 0 0 1 11.985 3a1.784 1.784 0 0 1 1.546.888l3.943 6.843"/><path d="m13.378 9.633 4.096 1.098 1.097-4.096"/>'),
  },
  {
    id: 'pet-1',
    name: 'PET 1 (พลาสติก PET)',
    category: 'compliance',
    svg: wrapSvg('<path d="M12 3 4 17h16L12 3z"/><text x="12" y="14.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="6" font-weight="700" fill="#202124" stroke="none">1</text><text x="12" y="21.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="4.5" font-weight="700" fill="#202124" stroke="none">PET</text>'),
  },
  {
    id: 'weee-nobin',
    name: 'WEEE / Do Not Trash (ห้ามทิ้งถังขยะ)',
    category: 'compliance',
    svg: wrapSvg('<path d="M7 6h10l-1 13H8L7 6z"/><path d="M5 6h14"/><path d="m4 4 16 16"/><path d="m20 4-16 16"/><rect x="6" y="20" width="12" height="2" fill="#202124"/>'),
  },
  {
    id: 'tidy-man',
    name: 'Dispose Properly (ทิ้งลงถังขยะ)',
    category: 'compliance',
    svg: wrapSvg('<path d="M13 11h6l-1 9h-4l-1-9z"/><circle cx="7" cy="6" r="1.5"/><path d="M5 10h4v9H5z"/><path d="M9 11l3-1"/>'),
  },
  {
    id: 'ce-mark',
    name: 'CE Mark (มาตรฐานยุโรป)',
    category: 'compliance',
    svg: wrapSvg('<path d="M10 6a6 6 0 1 0 0 12"/><path d="M20 6a6 6 0 1 0 0 12"/><path d="M14 12h4"/>'),
  },
  {
    id: 'fcc-mark',
    name: 'FCC Mark',
    category: 'compliance',
    svg: textBadgeSvg('FCC'),
  },
  {
    id: 'rohs-mark',
    name: 'RoHS Compliant',
    category: 'compliance',
    svg: textBadgeSvg('RoHS', 'OK'),
  },
  {
    id: 'ukca-mark',
    name: 'UKCA Mark',
    category: 'compliance',
    svg: textBadgeSvg('UK', 'CA'),
  },
  {
    id: 'iso-cert',
    name: 'ISO Certified (มาตรฐาน ISO)',
    category: 'compliance',
    svg: textBadgeSvg('ISO'),
  },
  {
    id: 'eco-leaf',
    name: 'Eco Friendly (รักษ์โลก)',
    category: 'compliance',
    svg: wrapSvg('<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>'),
  },
  {
    id: 'qc-passed',
    name: 'QC Passed (ผ่าน QC)',
    category: 'compliance',
    svg: wrapSvg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  },

  // 4. Food, Pharma & Care
  {
    id: 'food-safe',
    name: 'Food Safe (สัมผัสอาหารได้)',
    category: 'care',
    svg: wrapSvg('<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>'),
  },
  {
    id: 'mfg-factory',
    name: 'Manufacturer / MFG (ผู้ผลิต)',
    category: 'care',
    svg: wrapSvg('<path d="M2 20h20V9l-5 4V9l-5 4V4H2v16z"/>'),
  },
  {
    id: 'exp-hourglass',
    name: 'Expiry / Use By (วันหมดอายุ)',
    category: 'care',
    svg: wrapSvg('<path d="M6 2h12M6 22h12"/><path d="M7 2c0 5 5 7 5 10s-5 5-5 10"/><path d="M17 2c0 5-5 7-5 10s5 5 5 10"/>'),
  },
  {
    id: 'lot-badge',
    name: 'LOT / Batch Code (ล็อตผลิต)',
    category: 'care',
    svg: textBadgeSvg('LOT'),
  },
  {
    id: 'medical-rx',
    name: 'Medical / Pharmacy (ยา/เวชภัณฑ์)',
    category: 'care',
    svg: wrapSvg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 7v10M7 12h10"/>'),
  },
  {
    id: 'thermometer',
    name: 'Temperature Limit (ช่วงอุณหภูมิ)',
    category: 'care',
    svg: wrapSvg('<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>'),
  },
  {
    id: 'wash-30',
    name: 'Wash 30°C (ซักน้ำเย็น)',
    category: 'care',
    svg: wrapSvg('<path d="M3 8h18l-2 10H5L3 8z"/><path d="M4 11c2 1 4-1 6 0s4-1 6 0 4-1 4 0"/><text x="12" y="16" text-anchor="middle" font-family="Arial,sans-serif" font-size="5.5" font-weight="700" fill="#202124" stroke="none">30°</text>'),
  },
  {
    id: 'no-bleach',
    name: 'Do Not Bleach (ห้ามฟอกขาว)',
    category: 'care',
    svg: wrapSvg('<path d="M12 4 3 19h18L12 4z"/><path d="m4 5 16 14M20 5 4 19"/>'),
  },
  {
    id: 'no-iron',
    name: 'Do Not Iron (ห้ามรีด)',
    category: 'care',
    svg: wrapSvg('<path d="M4 16h16l-2-6H8l-4 6z"/><path d="M8 10V7h7"/><path d="m4 5 16 14M20 5 4 19"/>'),
  },
  {
    id: 'dry-clean',
    name: 'Dry Clean (ซักแห้ง)',
    category: 'care',
    svg: wrapSvg('<circle cx="12" cy="12" r="8"/><text x="12" y="15" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#202124" stroke="none">P</text>'),
  },

  // 5. Retail, Contact & General
  {
    id: 'check-badge',
    name: 'Verified (รับรอง)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>'),
  },
  {
    id: 'phone',
    name: 'Phone (โทร)',
    category: 'retail',
    svg: wrapSvg('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>'),
  },
  {
    id: 'globe',
    name: 'Website (เว็บไซต์)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'),
  },
  {
    id: 'email',
    name: 'Email (อีเมล)',
    category: 'retail',
    svg: wrapSvg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>'),
  },
  {
    id: 'location-pin',
    name: 'Location (ที่ตั้ง)',
    category: 'retail',
    svg: wrapSvg('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>'),
  },
  {
    id: 'clock',
    name: 'Time / Hours (เวลา)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
  },
  {
    id: 'star',
    name: 'Star / Grade (ดาว)',
    category: 'retail',
    svg: wrapSvg('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'),
  },
  {
    id: 'price-tag',
    name: 'Price Tag (ป้ายราคา)',
    category: 'retail',
    svg: wrapSvg('<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r="1.5"/>'),
  },
  {
    id: 'scan-qr',
    name: 'Scan Here (สแกน)',
    category: 'retail',
    svg: wrapSvg('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="7" width="4" height="4"/><rect x="7" y="13" width="4" height="4"/><path d="M13 13h4v4h-4"/>'),
  },
  {
    id: 'arrow-right',
    name: 'Arrow Right (ลูกศรขวา)',
    category: 'retail',
    svg: wrapSvg('<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>'),
  },
  {
    id: 'arrow-up',
    name: 'Arrow Up (ลูกศรขึ้น)',
    category: 'retail',
    svg: wrapSvg('<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>'),
  },

  // 6. Extended Shipping & Warehouse
  {
    id: 'two-person-lift',
    name: '2-Person Lift (ยก 2 คน)',
    category: 'shipping',
    svg: wrapSvg('<circle cx="7" cy="5" r="2"/><circle cx="17" cy="5" r="2"/><path d="M5 19v-7l2-3h2l1 4h4l1-4h2l2 3v7"/><rect x="9" y="13" width="6" height="5" rx="1"/>'),
  },
  {
    id: 'pallet',
    name: 'Palletized (วางบนพาเลท)',
    category: 'shipping',
    svg: wrapSvg('<rect x="4" y="4" width="16" height="10" rx="1"/><path d="M12 4v10M4 9h16M3 17h18M4 17v3M12 17v3M20 17v3"/>'),
  },
  {
    id: 'weight-kg',
    name: 'Weight / Mass (น้ำหนัก)',
    category: 'shipping',
    svg: wrapSvg('<path d="M6 9h12l2 11H4L6 9Z"/><circle cx="12" cy="6" r="2.5"/><text x="12" y="17" text-anchor="middle" font-family="Arial,sans-serif" font-size="6" font-weight="700" fill="#202124" stroke="none">KG</text>'),
  },
  {
    id: 'max-stack',
    name: 'Max Stack (จำกัดชั้นวาง)',
    category: 'shipping',
    svg: wrapSvg('<rect x="5" y="13" width="14" height="7" rx="1"/><rect x="5" y="4" width="14" height="7" rx="1"/><text x="12" y="9.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="5" font-weight="700" fill="#202124" stroke="none">MAX</text>'),
  },
  {
    id: 'do-not-drop',
    name: 'Do Not Drop (ห้ามโยน)',
    category: 'shipping',
    svg: wrapSvg('<rect x="6" y="10" width="12" height="10" rx="1"/><path d="M9 14l6 4M15 14l-6 4M4 4l16 16"/><path d="M12 3v4"/>'),
  },
  {
    id: 'do-not-roll',
    name: 'Do Not Roll (ห้ามกลิ้ง)',
    category: 'shipping',
    svg: wrapSvg('<circle cx="12" cy="12" r="7"/><path d="M8 12h8M5 5l14 14"/>'),
  },
  {
    id: 'air-freight',
    name: 'Air Freight (ทางอากาศ)',
    category: 'shipping',
    svg: wrapSvg('<path d="M2 16l20-5-20-5v4l10 1-10 1v4z"/><path d="M3 20h18"/>'),
  },
  {
    id: 'sea-freight',
    name: 'Sea Freight (ทางเรือ)',
    category: 'shipping',
    svg: wrapSvg('<path d="M3 16l2-6h14l2 6"/><path d="M7 10V6h10v4"/><path d="M2 19c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0"/>'),
  },
  {
    id: 'express-delivery',
    name: 'Express (ส่งด่วน)',
    category: 'shipping',
    svg: wrapSvg('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>'),
  },
  {
    id: 'center-of-gravity',
    name: 'Center of Gravity (จุดศูนย์ถ่วง)',
    category: 'shipping',
    svg: wrapSvg('<circle cx="12" cy="12" r="7"/><path d="M12 2v20M2 12h20"/><path d="M12 12h7a7 7 0 0 1-7 7v-7z" fill="#202124" stroke="none"/>'),
  },
  {
    id: 'sling-here',
    name: 'Sling Here (จุดคล้องสลิง)',
    category: 'shipping',
    svg: wrapSvg('<path d="M12 3v8M8 11h8l-4 9-4-9z"/><path d="M6 20h12"/>'),
  },
  {
    id: 'clamp-here',
    name: 'Clamp Here (จุดหนีบ)',
    category: 'shipping',
    svg: wrapSvg('<rect x="8" y="6" width="8" height="12" rx="1"/><path d="M2 12h5M17 12h5M5 9l2 3-2 3M19 9l-2 3 2 3"/>'),
  },

  // 7. Extended Safety & GHS
  {
    id: 'lithium-battery',
    name: 'Lithium Battery (แบตลิเธียม)',
    category: 'safety',
    svg: wrapSvg('<rect x="3" y="6" width="16" height="12" rx="2"/><path d="M19 10h2v4h-2M12 8l-2 4h3l-1 4"/>'),
  },
  {
    id: 'high-temp',
    name: 'Hot Surface (พื้นผิวร้อน)',
    category: 'safety',
    svg: wrapSvg('<path d="M3 18h18"/><path d="M8 14c-1-2 1-4 0-6M12 14c-1-2 1-4 0-6M16 14c-1-2 1-4 0-6"/>'),
  },
  {
    id: 'pinch-hazard',
    name: 'Pinch Point (ระวังหนีบ)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 20 2 20"/><path d="M9 16l3-5 3 5M12 8v3"/>'),
  },
  {
    id: 'slip-hazard',
    name: 'Slippery (ระวังลื่น)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 20 2 20"/><circle cx="12" cy="9" r="1"/><path d="M10 13l3 1-2 3M9 17h6"/>'),
  },
  {
    id: 'laser-radiation',
    name: 'Laser Hazard (แสงเลเซอร์)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 20 2 20"/><circle cx="12" cy="14" r="1.5" fill="#202124"/><path d="M12 9v3M12 16v2M8 14h2M14 14h2M9 11l1.5 1.5M15 11l-1.5 1.5"/>'),
  },
  {
    id: 'magnetic-field',
    name: 'Magnetic (สนามแม่เหล็ก)',
    category: 'safety',
    svg: wrapSvg('<path d="M6 5v7a6 6 0 0 0 12 0V5"/><path d="M6 5h3v7a3 3 0 0 0 6 0V5h3"/><path d="M6 8h3M15 8h3"/>'),
  },
  {
    id: 'compressed-gas',
    name: 'Compressed Gas (ก๊าซอัด)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 12 12 22 2 12"/><rect x="7.5" y="10" width="9" height="4" rx="2"/>'),
  },
  {
    id: 'oxidizer',
    name: 'Oxidizer (สารออกซิไดซ์)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 12 12 22 2 12"/><circle cx="12" cy="14" r="2.5"/><path d="M12 7c1.5 1.5 2 3 0 4.5-2-1.5-1.5-3 0-4.5z"/>'),
  },
  {
    id: 'health-hazard',
    name: 'Health Hazard (อันตรายสุขภาพ)',
    category: 'safety',
    svg: wrapSvg('<polygon points="12 2 22 12 12 22 2 12"/><circle cx="12" cy="8.5" r="1.5"/><path d="M10 18v-4l-2-2 4-1 4 1-2 2v4"/>'),
  },
  {
    id: 'no-smoking',
    name: 'No Smoking (ห้ามสูบบุหรี่)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M6 13h9v2H6zM17 13h1v2h-1zM5.6 5.6l12.8 12.8"/>'),
  },
  {
    id: 'no-open-flame',
    name: 'No Open Flame (ห้ามจุดไฟ)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7c2 2 2.5 4.5 0 6.5-2.5-2-2-4.5 0-6.5z"/><path d="M5.6 5.6l12.8 12.8"/>'),
  },
  {
    id: 'wear-gloves',
    name: 'Wear Gloves (สวมถุงมือ)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M9 17v-5l-1-3h1.5l1 2.5V7h1.5v4.5L13 8h1.5v4l1-2.5H17l-1.5 4.5V17z"/>'),
  },
  {
    id: 'wear-goggles',
    name: 'Eye Protection (สวมแว่นตา)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><rect x="6" y="10" width="5" height="4" rx="1.5"/><rect x="13" y="10" width="5" height="4" rx="1.5"/><path d="M11 12h2"/>'),
  },
  {
    id: 'keep-out-children',
    name: 'Keep Out of Children (พ้นมือเด็ก)',
    category: 'safety',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="2"/><path d="M9 16c0-2 1.5-3 3-3s3 1 3 3"/><path d="M5.6 5.6l12.8 12.8"/>'),
  },

  // 8. Extended Compliance, Standards & Eco
  {
    id: 'ul-listed',
    name: 'UL Listed (มาตรฐาน UL)',
    category: 'compliance',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><text x="12" y="14.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="800" fill="#202124" stroke="none">UL</text>'),
  },
  {
    id: 'tuv-mark',
    name: 'TÜV Certified (มาตรฐาน TÜV)',
    category: 'compliance',
    svg: textBadgeSvg('TÜV'),
  },
  {
    id: 'tis-mark',
    name: 'TIS / มอก. (มาตรฐานไทย)',
    category: 'compliance',
    svg: textBadgeSvg('มอก.', 'TIS'),
  },
  {
    id: 'fda-thai',
    name: 'อย. เลขสารบบอาหาร 13 หลัก (FDA Thailand)',
    category: 'compliance',
    svg: buildThaiFdaSvg('12-3-45678-9-0000'),
  },
  {
    id: 'fda-thai-blank',
    name: 'อย. กรอบเปล่า ไม่มีตัวเลข (FDA Blank)',
    category: 'compliance',
    svg: buildThaiFdaSvg(''),
  },
  {
    id: 'halal-mark',
    name: 'Halal (ฮาลาล)',
    category: 'compliance',
    svg: textBadgeSvg('HALAL'),
  },
  {
    id: 'gmp-mark',
    name: 'GMP Certified (มาตรฐาน GMP)',
    category: 'compliance',
    svg: textBadgeSvg('GMP'),
  },
  {
    id: 'haccp-mark',
    name: 'HACCP Certified',
    category: 'compliance',
    svg: textBadgeSvg('HACCP'),
  },
  {
    id: 'iso-9001',
    name: 'ISO 9001 Quality',
    category: 'compliance',
    svg: textBadgeSvg('ISO', '9001'),
  },
  {
    id: 'fsc-mark',
    name: 'FSC Forest (ป่าไม้ยั่งยืน)',
    category: 'compliance',
    svg: textBadgeSvg('FSC'),
  },
  {
    id: 'vegan-leaf',
    name: 'Vegan (วีแกน)',
    category: 'compliance',
    svg: wrapSvg('<path d="M12 20V10"/><path d="M12 14c-4 0-7-3-7-7 4 0 7 3 7 7z"/><path d="M12 11c4 0 7-3 7-7-4 0-7 3-7 7z"/>'),
  },
  {
    id: 'organic-leaf',
    name: 'Organic / Eco (ออร์แกนิค)',
    category: 'compliance',
    svg: wrapSvg('<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.4 19 2c1 2 2 4.1 2 8 0 5.5-4.5 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>'),
  },
  {
    id: 'green-dot',
    name: 'Green Dot (บรรจุภัณฑ์รีไซเคิล)',
    category: 'compliance',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M8 10c2-2 6-2 7 1-1 3-5 3-7 1"/><path d="M16 14c-2 2-6 2-7-1"/>'),
  },
  {
    id: 'dpp-passport',
    name: 'EU DPP (Digital Passport)',
    category: 'compliance',
    svg: textBadgeSvg('DPP', 'EU ESPR'),
  },
  {
    id: 'hdpe-2',
    name: 'HDPE 2 (พลาสติก 2)',
    category: 'compliance',
    svg: wrapSvg('<polygon points="12 3 21 19 3 19"/><text x="12" y="16" text-anchor="middle" font-family="Arial,sans-serif" font-size="6.5" font-weight="700" fill="#202124" stroke="none">2</text>'),
  },
  {
    id: 'pp-5',
    name: 'PP 5 (พลาสติก 5)',
    category: 'compliance',
    svg: wrapSvg('<polygon points="12 3 21 19 3 19"/><text x="12" y="16" text-anchor="middle" font-family="Arial,sans-serif" font-size="6.5" font-weight="700" fill="#202124" stroke="none">5</text>'),
  },

  // 9. Extended Food, Pharma & Care
  {
    id: 'lot-batch',
    name: 'LOT / Batch (รหัสล็อต)',
    category: 'care',
    svg: textBadgeSvg('LOT'),
  },
  {
    id: 'mfg-date',
    name: 'MFG Date (วันผลิต)',
    category: 'care',
    svg: textBadgeSvg('MFG'),
  },
  {
    id: 'exp-date',
    name: 'EXP Date (วันหมดอายุ)',
    category: 'care',
    svg: textBadgeSvg('EXP'),
  },
  {
    id: 'sterile',
    name: 'STERILE (ปราศจากเชื้อ)',
    category: 'care',
    svg: textBadgeSvg('STERILE'),
  },
  {
    id: 'single-use',
    name: 'Single Use (ใช้ครั้งเดียว)',
    category: 'care',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><text x="12" y="15" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" font-weight="700" fill="#202124" stroke="none">2</text><path d="M5.6 5.6l12.8 12.8"/>'),
  },
  {
    id: 'rx-only',
    name: 'Rx Only (ยาควบคุม)',
    category: 'care',
    svg: textBadgeSvg('Rx', 'ONLY'),
  },
  {
    id: 'keep-frozen',
    name: 'Keep Frozen (แช่แข็ง -18°C)',
    category: 'care',
    svg: wrapSvg('<path d="M12 2v20M4.9 7l14.2 10M19.1 7L4.9 17"/><path d="M10 4l2 2 2-2M10 20l2-2 2 2"/>'),
  },
  {
    id: 'refrigerate',
    name: 'Refrigerate (แช่เย็น 2-8°C)',
    category: 'care',
    svg: wrapSvg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 10h14M8 6v2M8 13v3"/>'),
  },
  {
    id: 'gluten-free',
    name: 'Gluten Free (ปลอดกลูเตน)',
    category: 'care',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M12 6v12M9 9l3 2 3-2M9 13l3 2 3-2M5.6 5.6l12.8 12.8"/>'),
  },
  {
    id: 'tumble-dry',
    name: 'Tumble Dry (อบแห้งได้)',
    category: 'care',
    svg: wrapSvg('<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="5"/>'),
  },
  {
    id: 'no-tumble-dry',
    name: 'No Tumble Dry (ห้ามอบแห้ง)',
    category: 'care',
    svg: wrapSvg('<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="5"/><path d="M4 4l16 16M20 4L4 20"/>'),
  },
  {
    id: 'hand-wash',
    name: 'Hand Wash (ซักมือ)',
    category: 'care',
    svg: wrapSvg('<path d="M3 10h18l-2 9H5l-2-9Z"/><path d="M9 10V6a1 1 0 0 1 2 0v4M11 10V5a1 1 0 0 1 2 0v5M13 10V6a1 1 0 0 1 2 0v4"/>'),
  },
  {
    id: 'hang-dry',
    name: 'Line Dry (ตากราว)',
    category: 'care',
    svg: wrapSvg('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M5 7c4 4 10 4 14 0"/>'),
  },

  // 10. Extended Retail, Tech & General
  {
    id: 'shopping-bag',
    name: 'Shopping Bag (ถุงสินค้า)',
    category: 'retail',
    svg: wrapSvg('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>'),
  },
  {
    id: 'gift-box',
    name: 'Gift (ของขวัญ)',
    category: 'retail',
    svg: wrapSvg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9M7.5 8a2.5 2.5 0 1 1 2.5-2.5c0 1.4 0 2.5 0 2.5M16.5 8a2.5 2.5 0 1 0-2.5-2.5c0 1.4 0 2.5 0 2.5"/>'),
  },
  {
    id: 'verified-badge',
    name: 'Authentic (ของแท้)',
    category: 'retail',
    svg: wrapSvg('<path d="M12 2l2.4 2.1 3.2-.3.7 3.1 2.7 1.7-1.1 3 1.1 3-2.7 1.7-.7 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.7-3.1L3 15.4l1.1-3L3 9.4l2.7-1.7.7-3.1 3.2.3L12 2z"/><path d="m9 12 2 2 4-4"/>'),
  },
  {
    id: 'warranty-shield',
    name: 'Warranty (รับประกัน)',
    category: 'retail',
    svg: wrapSvg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  },
  {
    id: 'wifi-nfc',
    name: 'NFC / Wireless (ไร้สาย)',
    category: 'retail',
    svg: wrapSvg('<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="19" r="1" fill="#202124"/>'),
  },
  {
    id: 'bluetooth',
    name: 'Bluetooth (บลูทูธ)',
    category: 'retail',
    svg: wrapSvg('<path d="m7 7 10 10-5 5V2l5 5L7 17"/>'),
  },
  {
    id: 'usb-port',
    name: 'USB (ยูเอสบี)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="19" r="2"/><path d="M12 17V5l-2 2M12 5l2 2M12 14l-4-2V9M12 12l4-2V8"/>'),
  },
  {
    id: 'battery-full',
    name: 'Battery (แบตเตอรี่)',
    category: 'retail',
    svg: wrapSvg('<rect x="2" y="7" width="18" height="10" rx="2"/><path d="M22 10v4M6 10v4M10 10v4M14 10v4"/>'),
  },
  {
    id: 'size-badge',
    name: 'Size Badge (ป้ายไซส์)',
    category: 'retail',
    svg: textBadgeSvg('SIZE', 'M / L'),
  },
  {
    id: 'arrow-left',
    name: 'Arrow Left (ลูกศรซ้าย)',
    category: 'retail',
    svg: wrapSvg('<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>'),
  },
  {
    id: 'arrow-down',
    name: 'Arrow Down (ลูกศรลง)',
    category: 'retail',
    svg: wrapSvg('<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>'),
  },
  {
    id: 'check-circle',
    name: 'Approved (ผ่าน)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>'),
  },
  {
    id: 'info-circle',
    name: 'Info (ข้อมูล)',
    category: 'retail',
    svg: wrapSvg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
  },
  {
    id: 'calendar',
    name: 'Date / Calendar (วันที่)',
    category: 'retail',
    svg: wrapSvg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  },
];
