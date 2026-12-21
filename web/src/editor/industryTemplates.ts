import type { LabelDocument } from '../types';

export type IndustryCategory =
  | 'All'
  | 'Shipping & Logistics'
  | 'Retail & Apparel'
  | 'Food & Beverage'
  | 'Healthcare & Lab'
  | 'Warehouse & Asset'
  | 'Manufacturing & RFID'
  | 'Jewelry & Luxury';

export interface IndustryTemplate {
  id: string;
  industry: Exclude<IndustryCategory, 'All'>;
  sizeLabel: string;
  useCase: string;
  doc: LabelDocument;
}

export const INDUSTRY_CATEGORIES: IndustryCategory[] = [
  'All',
  'Shipping & Logistics',
  'Retail & Apparel',
  'Food & Beverage',
  'Healthcare & Lab',
  'Warehouse & Asset',
  'Manufacturing & RFID',
  'Jewelry & Luxury',
];

const obj = (
  id: string,
  name: string,
  kind: 'text' | 'barcode' | 'box' | 'line',
  x: number,
  y: number,
  width: number,
  height: number,
  content: string,
  fontSize = 3,
  bold = false,
  symbology: 'code128' | 'ean13' | 'qrcode' | 'datamatrix' = 'code128',
  fontName = 'Noto Sans',
) => ({
  id,
  name,
  kind,
  x,
  y,
  width,
  height,
  content,
  fontSize,
  bold,
  locked: false,
  symbology,
  fontName,
});

export const INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  // 1. Shipping & Logistics
  {
    id: 'ship-100x150',
    industry: 'Shipping & Logistics',
    sizeLabel: '100 × 150 mm (4"×6")',
    useCase: 'Global Courier Waybill',
    doc: {
      schemaVersion: 1,
      id: 'tpl-ship-100x150',
      revision: 0,
      title: 'Courier Waybill 100×150',
      width: 100,
      height: 150,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: true, gridStep: 2 },
      objects: [
        obj('hdr', 'Carrier', 'text', 6, 6, 88, 10, 'EXPRESS PARCEL', 7, true),
        obj('sep1', 'Line', 'line', 4, 18, 92, 0.5, ''),
        obj('to', 'Recipient', 'text', 6, 22, 88, 12, 'TO: Central Distribution Hub #4', 4.2, true),
        obj('addr', 'Address', 'text', 6, 34, 88, 10, 'Bangkok 10110 · Tel 02-000-0000', 3.2),
        obj('box', 'Frame', 'box', 4, 48, 92, 42, ''),
        obj('wt', 'Weight', 'text', 8, 54, 40, 6, 'WT: 2.40 KG', 4, true),
        obj('qr', 'Routing QR', 'barcode', 66, 52, 24, 24, 'TH202612110099', 2.2, false, 'qrcode'),
        obj('awb', 'AWB Barcode', 'barcode', 6, 104, 88, 28, 'TH202612110099', 3.5),
      ],
    },
  },
  {
    id: 'ship-100x100',
    industry: 'Shipping & Logistics',
    sizeLabel: '100 × 100 mm (4"×4")',
    useCase: 'Master Carton Compliance',
    doc: {
      schemaVersion: 1,
      id: 'tpl-ship-100x100',
      revision: 0,
      title: 'Master Carton 100×100',
      width: 100,
      height: 100,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: true, gridStep: 2 },
      objects: [
        obj('hdr', 'Title', 'text', 6, 6, 88, 8, 'MASTER CARTON · 24 PCS', 5, true),
        obj('sku', 'SKU', 'text', 6, 18, 88, 6, 'ITEM: CTN-8840-BLK', 3.8),
        obj('bc', 'Carton Barcode', 'barcode', 6, 36, 88, 44, '008850123400000018', 3.2),
      ],
    },
  },
  {
    id: 'ship-100x50',
    industry: 'Shipping & Logistics',
    sizeLabel: '100 × 50 mm (4"×2")',
    useCase: 'Parcel Tracking & Handling',
    doc: {
      schemaVersion: 1,
      id: 'tpl-ship-100x50',
      revision: 0,
      title: 'Tracking Strip 100×50',
      width: 100,
      height: 50,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('hdr', 'Handling', 'text', 5, 4, 90, 6, 'HANDLE WITH CARE · BATCH #B19', 3.8, true),
        obj('bc', 'Tracking', 'barcode', 5, 14, 90, 26, 'TRK-99402817', 3.2),
      ],
    },
  },

  // 2. Retail & Apparel
  {
    id: 'retail-50x25',
    industry: 'Retail & Apparel',
    sizeLabel: '50 × 25 mm (2"×1")',
    useCase: 'Standard SKU & Price Tag',
    doc: {
      schemaVersion: 1,
      id: 'tpl-retail-50x25',
      revision: 0,
      title: 'Retail Price 50×25',
      width: 50,
      height: 25,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('brand', 'Store', 'text', 3, 2, 26, 4, 'CAFE ROAST', 3.2, true),
        obj('price', 'Price', 'text', 31, 2, 16, 4, '129.00 THB', 2.6, true),
        obj('bc', 'SKU Barcode', 'barcode', 3, 9, 44, 11, 'SKU-10042', 2.5),
      ],
    },
  },
  {
    id: 'retail-38x25',
    industry: 'Retail & Apparel',
    sizeLabel: '38 × 25 mm (1.5"×1")',
    useCase: 'Cosmetics & Compact SKU',
    doc: {
      schemaVersion: 1,
      id: 'tpl-retail-38x25',
      revision: 0,
      title: 'Cosmetics Tag 38×25',
      width: 38,
      height: 25,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('name', 'Item', 'text', 2, 2, 34, 4, 'SERUM 30ML', 2.8, true),
        obj('bc', 'Barcode', 'barcode', 2, 8, 34, 12, 'COS-3008', 2.2),
      ],
    },
  },
  {
    id: 'retail-60x40',
    industry: 'Retail & Apparel',
    sizeLabel: '60 × 40 mm',
    useCase: 'Shelf Edge & Product Info',
    doc: {
      schemaVersion: 1,
      id: 'tpl-retail-60x40',
      revision: 0,
      title: 'Shelf Price 60×40',
      width: 60,
      height: 40,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('name', 'Product', 'text', 4, 4, 52, 6, 'House Blend Coffee 250g', 3.8, true),
        obj('price', 'Price', 'text', 4, 11, 30, 6, '249.00 THB', 4.8, true),
        obj('ean', 'EAN-13', 'barcode', 4, 21, 36, 13, '8850000000010', 2.2, false, 'ean13'),
        obj('qr', 'QR', 'barcode', 44, 20, 12, 12, 'SKU-24900', 2, false, 'qrcode'),
      ],
    },
  },
  {
    id: 'retail-40x22',
    industry: 'Retail & Apparel',
    sizeLabel: '40 × 22 mm',
    useCase: 'Apparel Hang Tag',
    doc: {
      schemaVersion: 1,
      id: 'tpl-retail-40x22',
      revision: 0,
      title: 'Apparel Size 40×22',
      width: 40,
      height: 22,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('sz', 'Size', 'text', 3, 2, 34, 4, 'COTTON TEE · SIZE L', 2.8, true),
        obj('bc', 'Barcode', 'barcode', 3, 8, 34, 10, 'APP-L-902', 2.2),
      ],
    },
  },

  // 3. Food & Beverage
  {
    id: 'food-60x40',
    industry: 'Food & Beverage',
    sizeLabel: '60 × 40 mm',
    useCase: 'Thai FDA (อย.) & Lot/Exp',
    doc: {
      schemaVersion: 1,
      id: 'tpl-food-60x40',
      revision: 0,
      title: 'Food & Thai FDA 60×40',
      width: 60,
      height: 40,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('title', 'Product', 'text', 4, 4, 52, 6, 'ชาเขียวออร์แกนิก 250g', 4, true, 'code128', 'Noto Sans Thai'),
        obj('lot', 'Lot/Exp', 'text', 4, 12, 34, 4, 'LOT: 2612A  EXP: 12/2027', 2.6),
        obj('ean', 'EAN-13', 'barcode', 4, 22, 34, 13, '8850000000010', 2.2, false, 'ean13'),
        obj('qr', 'GS1 Link', 'barcode', 43, 20, 13, 13, 'https://id.gs1.org/01/0885000000010', 2.2, false, 'qrcode'),
      ],
    },
  },
  {
    id: 'food-80x50',
    industry: 'Food & Beverage',
    sizeLabel: '80 × 50 mm',
    useCase: 'Cold Chain & Ingredients',
    doc: {
      schemaVersion: 1,
      id: 'tpl-food-80x50',
      revision: 0,
      title: 'Cold Chain Food 80×50',
      width: 80,
      height: 50,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('title', 'Product', 'text', 4, 4, 72, 6, 'FRESH SALMON FILLET 500g', 4.2, true),
        obj('temp', 'Storage', 'text', 4, 12, 72, 4, 'KEEP CHILLED 0°C – 4°C · PACKED 11/12/2026', 2.8),
        obj('bc', 'GS1-128', 'barcode', 4, 22, 72, 18, '010885000000001017261218', 2.8),
      ],
    },
  },

  // 4. Healthcare & Lab
  {
    id: 'health-25x12',
    industry: 'Healthcare & Lab',
    sizeLabel: '25 × 12 mm',
    useCase: 'Micro Vial / Test Tube',
    doc: {
      schemaVersion: 1,
      id: 'tpl-health-25x12',
      revision: 0,
      title: 'Lab Vial Micro 25×12',
      width: 25,
      height: 12,
      settings: { unit: 'mm', dpi: 600, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('id', 'Specimen', 'text', 1.5, 1.5, 13, 3, 'SPEC-904', 2, true),
        obj('dm', 'DataMatrix', 'barcode', 15, 1.5, 8.5, 8.5, 'SPEC-904-2026', 1.5, false, 'datamatrix'),
      ],
    },
  },
  {
    id: 'health-50x25',
    industry: 'Healthcare & Lab',
    sizeLabel: '50 × 25 mm (2"×1")',
    useCase: 'Pharmacy Prescription',
    doc: {
      schemaVersion: 1,
      id: 'tpl-health-50x25',
      revision: 0,
      title: 'Pharmacy Bottle 50×25',
      width: 50,
      height: 25,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('rx', 'Rx', 'text', 3, 2, 44, 4, 'RX #88210 · AMOXICILLIN 500MG', 2.7, true),
        obj('dir', 'Dosage', 'text', 3, 7, 44, 3, 'Take 1 capsule 3 times daily', 2.3),
        obj('bc', 'NDC', 'barcode', 3, 13, 44, 8, 'RX88210500', 2.2),
      ],
    },
  },
  {
    id: 'health-100x50',
    industry: 'Healthcare & Lab',
    sizeLabel: '100 × 50 mm (4"×2")',
    useCase: 'Specimen Bag / Blood Bag',
    doc: {
      schemaVersion: 1,
      id: 'tpl-health-100x50',
      revision: 0,
      title: 'Specimen Bag 100×50',
      width: 100,
      height: 50,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('hdr', 'Lab', 'text', 5, 4, 90, 6, 'BIOHAZARD SPECIMEN · STAT', 4.2, true),
        obj('pt', 'Patient', 'text', 5, 12, 60, 5, 'WARD: ICU-02 · TYPE: O+', 3.2),
        obj('bc', 'Accession', 'barcode', 5, 22, 65, 20, 'LAB-2026-4419', 3),
        obj('qr', 'QR', 'barcode', 75, 18, 20, 20, 'LAB-2026-4419', 2, false, 'qrcode'),
      ],
    },
  },

  // 5. Warehouse & Asset
  {
    id: 'wh-50x50',
    industry: 'Warehouse & Asset',
    sizeLabel: '50 × 50 mm (2"×2")',
    useCase: 'Square Bin Location',
    doc: {
      schemaVersion: 1,
      id: 'tpl-wh-50x50',
      revision: 0,
      title: 'Bin Location 50×50',
      width: 50,
      height: 50,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: true, gridStep: 2 },
      objects: [
        obj('loc', 'Bin', 'text', 4, 4, 42, 8, 'A-04-B2', 6.5, true),
        obj('qr', 'Bin QR', 'barcode', 10, 15, 30, 30, 'BIN:A-04-B2', 2.5, false, 'qrcode'),
      ],
    },
  },
  {
    id: 'wh-76x50',
    industry: 'Warehouse & Asset',
    sizeLabel: '76 × 50 mm (3"×2")',
    useCase: 'Equipment & Pallet Marker',
    doc: {
      schemaVersion: 1,
      id: 'tpl-wh-76x50',
      revision: 0,
      title: 'Pallet Marker 76×50',
      width: 76,
      height: 50,
      settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('hdr', 'Rack', 'text', 4, 4, 68, 7, 'RACK Z-12 · BAY 08', 5, true),
        obj('bc', 'Barcode', 'barcode', 4, 16, 68, 26, 'LOC-Z12-08', 3),
      ],
    },
  },

  // 6. Manufacturing & RFID
  {
    id: 'mfg-70x25-rfid',
    industry: 'Manufacturing & RFID',
    sizeLabel: '70 × 25 mm',
    useCase: 'RAIN UHF RFID Asset Tag',
    doc: {
      schemaVersion: 1,
      id: 'tpl-mfg-70x25',
      revision: 0,
      title: 'UHF RFID Asset 70×25',
      width: 70,
      height: 25,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('title', 'Asset', 'text', 4, 3, 42, 5, 'ASSET #IT-8801', 3.8, true),
        obj('epc', 'EPC', 'text', 4, 10, 42, 4, 'EPC: 3034257BF400B78000000001', 2.2, false, 'code128', 'JetBrains Mono'),
        obj('qr', 'QR', 'barcode', 50, 4, 16, 16, 'IT-8801', 2.2, false, 'qrcode'),
      ],
    },
  },
  {
    id: 'mfg-30x15-pcb',
    industry: 'Manufacturing & RFID',
    sizeLabel: '30 × 15 mm',
    useCase: 'PCB / Electronics Serial',
    doc: {
      schemaVersion: 1,
      id: 'tpl-mfg-30x15',
      revision: 0,
      title: 'PCB Serial 30×15',
      width: 30,
      height: 15,
      settings: { unit: 'mm', dpi: 600, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('sn', 'Serial', 'text', 2, 2, 15, 4, 'SN:2612-091', 2.3, true, 'code128', 'JetBrains Mono'),
        obj('rev', 'Rev', 'text', 2, 7, 15, 4, 'REV 2.4 · 5V', 2.1),
        obj('dm', 'DataMatrix', 'barcode', 18, 2, 10, 10, 'SN2612091R24', 1.6, false, 'datamatrix'),
      ],
    },
  },

  // 7. Jewelry & Luxury
  {
    id: 'jewel-55x12',
    industry: 'Jewelry & Luxury',
    sizeLabel: '55 × 12 mm (Dumbbell)',
    useCase: 'Ring / Watch Tail Tag',
    doc: {
      schemaVersion: 1,
      id: 'tpl-jewel-55x12',
      revision: 0,
      title: 'Jewelry Tag 55×12',
      width: 55,
      height: 12,
      settings: { unit: 'mm', dpi: 300, gridVisible: true, snapToGrid: false, gridStep: 1 },
      objects: [
        obj('mat', 'Spec', 'text', 2, 2, 20, 3, '18K GOLD · 2.4g', 2.1, true),
        obj('price', 'Price', 'text', 2, 6, 20, 3, '18,900 THB', 2.1),
        obj('qr', 'QR', 'barcode', 43, 1.5, 9, 9, 'JW-18K-044', 1.5, false, 'qrcode'),
      ],
    },
  },
];
