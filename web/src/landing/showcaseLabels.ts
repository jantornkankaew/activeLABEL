import { buildThaiFdaSvg, symbolToDataUrl } from '../editor/symbols';
import type { LabelDocument, LabelObject } from '../types';

export interface ShowcaseLabel {
  id: 'retail-coffee' | 'waybill-100x100' | 'food-fda';
  tabLabel: string;
  shortTitle: string;
  doc: LabelDocument;
}

const el = (
  id: string,
  name: string,
  kind: LabelObject['kind'],
  x: number,
  y: number,
  width: number,
  height: number,
  content: string,
  extra: Partial<LabelObject> = {},
): LabelObject => ({
  id,
  name,
  kind,
  x,
  y,
  width,
  height,
  content,
  fontSize: 3,
  bold: false,
  locked: false,
  symbology: 'code128',
  fontName: 'Noto Sans',
  ...extra,
});

const thaiFdaDataUrl = symbolToDataUrl(buildThaiFdaSvg('10-1-04862-5-0019'));

export const SHOWCASE_LABELS: ShowcaseLabel[] = [
  {
    id: 'retail-coffee',
    tabLabel: 'Retail 60×35',
    shortTitle: 'ฉลากราคาสินค้า',
    doc: {
      schemaVersion: 1,
      id: 'showcase-retail-coffee',
      revision: 0,
      title: 'Siam Roastery Retail Tag',
      width: 60,
      height: 35,
      settings: { unit: 'mm', dpi: 203, gridVisible: false, snapToGrid: false, gridStep: 1 },
      objects: [
        el('brand', 'Brand', 'text', 3.5, 2.5, 36, 5, 'SIAM ROASTERY', { fontSize: 3.9, bold: true }),
        el('price', 'Price', 'text', 43, 2.5, 13.5, 5, '฿290', {
          fontSize: 4.1,
          bold: true,
          autoSize: false,
          textAlign: 'right',
        }),
        el('sep', 'Divider', 'line', 3.5, 8.2, 53, 0.4, ''),
        el('prod', 'Product', 'text', 3.5, 9.6, 53, 4.4, 'Single Origin Arabica · 250g', {
          fontSize: 2.85,
          bold: true,
        }),
        el('meta', 'Lot Info', 'text', 3.5, 14.0, 53, 3.2, 'MFG 21/12/26 · LOT A42 · Medium Roast', {
          fontSize: 2.05,
        }),
        el('ean', 'EAN-13 Barcode', 'barcode', 4, 18.2, 52, 14.2, '8859123400295', {
          symbology: 'ean13',
          showHumanReadable: true,
          hriFontSize: 2.55,
          textAlign: 'center',
        }),
      ],
    },
  },
  {
    id: 'waybill-100x100',
    tabLabel: 'Waybill 100×100',
    shortTitle: 'ใบปะหน้าขนส่ง',
    doc: {
      schemaVersion: 1,
      id: 'showcase-waybill-100x100',
      revision: 0,
      title: 'Active Express Waybill',
      width: 100,
      height: 100,
      settings: { unit: 'mm', dpi: 203, gridVisible: false, snapToGrid: false, gridStep: 1 },
      objects: [
        el('outer', 'Outer Frame', 'box', 2.5, 2.5, 95, 95, ''),
        el('carrier', 'Carrier', 'text', 6, 5.5, 54, 8, 'ACTIVE EXPRESS', { fontSize: 6.2, bold: true }),
        el('pri-box', 'Priority Box', 'box', 68, 5.5, 26, 12, ''),
        el('pri-txt', 'Priority Label', 'text', 69, 6.8, 24, 5, 'PRIORITY', {
          fontSize: 3.4,
          bold: true,
          autoSize: false,
          textAlign: 'center',
        }),
        el('hub-txt', 'Hub Code', 'text', 69, 11.8, 24, 4.5, 'BKK-04 · E', {
          fontSize: 2.8,
          bold: true,
          autoSize: false,
          textAlign: 'center',
        }),
        el('sep1', 'Top Line', 'line', 2.5, 20.5, 95, 0.6, ''),
        el('to-hdr', 'To Label', 'text', 6, 23, 55, 5.5, 'TO: Central Distribution Hub #4', {
          fontSize: 3.7,
          bold: true,
        }),
        el('to-addr', 'Address', 'text', 6, 29, 58, 4.5, 'Watthana, Bangkok 10110', {
          fontSize: 3.0,
        }),
        el('to-tel', 'Phone', 'text', 6, 34, 58, 4.5, 'Tel: 02-000-0000 · Ref: SO-2612-0084', {
          fontSize: 2.65,
        }),
        el('sep2', 'Mid Line', 'line', 2.5, 41.5, 95, 0.5, ''),
        el('spec-box', 'Spec Frame', 'box', 6, 44.5, 58, 20, ''),
        el('wt', 'Weight', 'text', 9, 47.5, 50, 5, 'WT: 2.40 KG    PCS: 1 / 1', {
          fontSize: 3.25,
          bold: true,
        }),
        el('cod', 'COD', 'text', 9, 54.5, 50, 5, 'COD: ฿0 (PREPAID)   DROP: HUB-E', {
          fontSize: 2.75,
        }),
        el('qr', 'Routing QR', 'barcode', 70, 44.5, 21, 21, 'TH261209884102', {
          symbology: 'qrcode',
          showHumanReadable: false,
        }),
        el('sep3', 'Barcode Line', 'line', 2.5, 68, 95, 0.5, ''),
        el('awb', 'Tracking Barcode', 'barcode', 7, 71, 86, 23.5, 'TH261209884102', {
          symbology: 'code128',
          showHumanReadable: true,
          hriFontSize: 3.4,
          textAlign: 'center',
        }),
      ],
    },
  },
  {
    id: 'food-fda',
    tabLabel: 'Food & อย. 70×45',
    shortTitle: 'ฉลากสินค้า & อย.',
    doc: {
      schemaVersion: 1,
      id: 'showcase-food-fda',
      revision: 0,
      title: 'Organic Matcha FDA Label',
      width: 70,
      height: 45,
      settings: { unit: 'mm', dpi: 300, gridVisible: false, snapToGrid: false, gridStep: 1 },
      objects: [
        el('title', 'Product Thai', 'text', 4, 3.2, 62, 6, 'ชาเขียวมัทฉะออร์แกนิก 100%', {
          fontSize: 4.1,
          bold: true,
          fontName: 'Noto Sans Thai',
        }),
        el('sub', 'Meta', 'text', 4, 9.6, 44, 4, 'น้ำหนักสุทธิ 250 กรัม · LOT: 2612A', {
          fontSize: 2.35,
          fontName: 'Noto Sans Thai',
        }),
        el('exp', 'Expiry', 'text', 4, 13.8, 44, 3.5, 'MFG: 21/12/2026   EXP: 21/12/2027', {
          fontSize: 2.25,
          bold: true,
        }),
        el('fda', 'Thai FDA', 'image', 4, 18.8, 30, 7.2, thaiFdaDataUrl),
        el('sep', 'Divider', 'line', 4, 27.2, 62, 0.4, ''),
        el('ean', 'EAN-13 Barcode', 'barcode', 4, 28.6, 45, 13.8, '8851234567898', {
          symbology: 'ean13',
          showHumanReadable: true,
          hriFontSize: 2.55,
          textAlign: 'center',
        }),
        el('qr', 'GS1 Digital Link', 'barcode', 52, 28.5, 13.8, 13.8, 'https://id.gs1.org/01/08851234567898', {
          symbology: 'qrcode',
          showHumanReadable: false,
        }),
      ],
    },
  },
];
