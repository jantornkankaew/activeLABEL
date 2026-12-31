export type Kind = 'text' | 'barcode' | 'image' | 'box' | 'line' | 'gda';
export type TextAlign = 'left' | 'center' | 'right';
export type ThaiGdaStyle = 'canister' | 'pill' | 'pill-split' | 'compact-bar';

export interface ThaiGdaConfig {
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

export type AnchorPoint =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
export type MeasurementUnit = 'mm' | 'cm' | 'inch' | 'dot';
export type Symbology =
  | 'code128'
  | 'code39'
  | 'code93'
  | 'ean13'
  | 'ean8'
  | 'upca'
  | 'upce'
  | 'interleaved2of5'
  | 'qrcode'
  | 'datamatrix'
  | 'pdf417';

export interface DocumentSettings {
  unit: MeasurementUnit;
  dpi: number;
  gridVisible: boolean;
  snapToGrid: boolean;
  gridStep: number;
  paperWidthMm?: number;
  paperHeightMm?: number;
  acrossGapMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
  marginTopMm?: number;
  marginBottomMm?: number;
}

export interface LabelVariable {
  name: string;
  label: string;
  value: string;
  prompt: boolean;
}

export type DataSourceType = 'fixed' | 'datasource' | 'datetime' | 'serialize' | 'function';

export type SerialFormat = 'decimal' | 'hex' | 'alpha';

export type DataFunctionKind =
  | 'upper'
  | 'lower'
  | 'trim'
  | 'ean_checkdigit'
  | 'concat_size'
  | 'uuid_short';

export type ExternalDataSourceKind = 'csv_file' | 'json_file' | 'sqlite_db' | 'rest_api' | 'manual_table';

export interface DataSourceConnection {
  id: string;
  name: string;
  kind: ExternalDataSourceKind;
  fileName?: string;
  dbPath?: string;
  tableName?: string;
  query?: string;
  endpointUrl?: string;
  columns: string[];
  rows: Record<string, string>[];
  updatedAt: number;
}

export interface DataBinding {
  sourceType: DataSourceType;
  prefix?: string;
  suffix?: string;
  fixedValue?: string;
  dataSourceId?: string;
  fieldName?: string;
  fallbackValue?: string;
  dateFormat?: string;
  offsetDays?: number;
  serialStart?: number;
  serialStep?: number;
  serialDigits?: number;
  serialPadChar?: string;
  serialFormat?: SerialFormat;
  functionExpr?: DataFunctionKind;
  functionInput?: string;
}

export interface LabelObject {
  id: string;
  name: string;
  kind: Kind;
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  dataBinding?: DataBinding;
  template?: string;
  fontSize: number;
  bold: boolean;
  italic?: boolean;
  underline?: boolean;
  autoSize?: boolean;
  wordWrap?: boolean;
  textAlign?: TextAlign;
  locked: boolean;
  positionLocked?: boolean;
  positionAnchor?: AnchorPoint;
  symbology: Symbology;
  fontName?: string;
  barcodeScale?: number;
  barHeightScale?: number;
  barTopStyle?: 'flat' | 'wave' | 'zigzag' | 'sawtooth' | 'bubble';
  showHumanReadable?: boolean;
  hriFontSize?: number;
  inverted?: boolean;
  gda?: ThaiGdaConfig;
}

export interface LabelDocument {
  schemaVersion: number;
  id: string;
  revision: number;
  title: string;
  width: number;
  height: number;
  objects: LabelObject[];
  variables?: LabelVariable[];
  dataSources?: DataSourceConnection[];
  settings: DocumentSettings;
}

export type Command =
  | { op: 'add'; object: LabelObject }
  | { op: 'update'; id: string; changes: Partial<Omit<LabelObject, 'id' | 'kind'>> }
  | { op: 'remove'; id: string }
  | { op: 'resize'; width: number; height: number }
  | { op: 'setVariables'; variables: LabelVariable[] }
  | { op: 'setDataSources'; dataSources: DataSourceConnection[] }
  | { op: 'setTitle'; title: string }
  | { op: 'setDocumentSettings'; settings: DocumentSettings };

export interface LabelVersionEntry {
  id: string;
  docId: string;
  revision: number;
  author: string;
  source: 'manual' | 'ai' | 'restore' | 'import';
  summary: string;
  timestamp: number;
  snapshot: LabelDocument;
}

export interface DocumentStateDto {
  document: LabelDocument;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ProposalDiff {
  added: string[];
  updated: string[];
  removed: string[];
  resized: [number, number] | null;
  warnings: string[];
}

export interface AiProposal {
  id: string;
  baseRevision: number;
  message: string;
  commands: Command[];
  previewDoc: LabelDocument;
  diff: ProposalDiff;
  source: 'model' | 'offlinedemo';
}

export interface AiProviderConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  maxTokens?: number;
}

export interface AiStatusDto {
  configured: boolean;
  model?: string | null;
  endpoint?: string | null;
  authMode?: string;
  accountEmail?: string | null;
  source?: string | null;
  verified?: boolean;
  latencyMs?: number | null;
  maskedKey?: string | null;
}

export interface NewPrintRecord {
  printerName: string;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  copies: number;
  dpi: number;
  mediaType: 'direct_thermal' | 'thermal_transfer';
  status: string;
}

export interface PrintRecord extends NewPrintRecord {
  id: string;
  createdAt: number;
}

export interface SizeUsage {
  sizeKey: string;
  widthMm: number;
  heightMm: number;
  jobs: number;
  labels: number;
  labelMeters: number;
}

export interface SupplySummary {
  totalJobs: number;
  totalLabels: number;
  totalLabelMeters: number;
  estimatedRibbonMeters: number;
  bySize: SizeUsage[];
}

export type DppStatus = 'draft' | 'published' | 'recalled';

export interface MaterialComponent {
  material: string;
  percentage: number;
  recycledPercentage: number;
  origin: string;
}

export interface ComplianceCert {
  standard: string;
  certNumber: string;
  issuer: string;
  validUntil: string;
}

export interface DigitalProductPassport {
  baseUrl: string;
  gtin: string;
  modelCode?: string;
  batch?: string;
  serial?: string;
  status?: DppStatus;
  esprCategory?: string;
  productName: string;
  manufacturer: string;
  manufacturerGln?: string;
  contactEmail?: string;
  originCountry: string;
  materials: string;
  materialBreakdown?: MaterialComponent[];
  substancesOfConcern?: string;
  carbonFootprintKg?: number;
  waterFootprintLiters?: number;
  repairabilityScore?: string;
  warrantyMonths?: number;
  certificates?: ComplianceCert[];
  recyclingInstructions: string;
}

export interface DppRecord {
  key: string;
  gtin14: string;
  digitalLink: string;
  scanCount: number;
  createdAt: number;
  updatedAt: number;
  passport: DigitalProductPassport;
}

export interface DppBatchItem {
  serial: string;
  digitalLink: string;
}

export interface PeriodUsage {
  period: string;
  jobs: number;
  labels: number;
  labelMeters: number;
  ribbonMeters: number;
}

export interface MediaUsage {
  mediaType: string;
  jobs: number;
  labels: number;
  labelMeters: number;
  ribbonMeters: number;
  sharePct: number;
}

export interface PrinterUsage {
  printerName: string;
  dpi: number;
  jobs: number;
  labels: number;
}

export interface SupplyAnalyticsReport {
  summary: SupplySummary;
  daily: PeriodUsage[];
  monthly: PeriodUsage[];
  yearly: PeriodUsage[];
  byMedia: MediaUsage[];
  byPrinter: PrinterUsage[];
}

export interface PendingPlacement {
  kind: Kind;
  label: string;
  width: number;
  height: number;
  overrides: Partial<LabelObject>;
}
