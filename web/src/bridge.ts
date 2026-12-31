import { invoke } from '@tauri-apps/api/core';
import { enqueuePrintTelemetry } from './telemetry';
import type {
  AiProposal,
  AiProviderConfig,
  AiStatusDto,
  Command,
  DocumentStateDto,
  LabelDocument,
} from './types';

function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// Lightweight browser fallback when running `npm run dev` outside Tauri.
let browserDoc: LabelDocument = {
  schemaVersion: 1,
  id: 'browser-seed',
  revision: 0,
  title: 'Product label',
  width: 50,
  height: 30,
  settings: { unit: 'mm', dpi: 203, gridVisible: true, snapToGrid: false, gridStep: 1 },
  objects: [
    {
      id: 'brand',
      name: 'Brand',
      kind: 'text',
      x: 3,
      y: 3,
      width: 27,
      height: 5,
      content: 'CAFE ROAST',
      fontSize: 5,
      bold: true,
      locked: false,
      symbology: 'code128',
      fontName: 'Noto Sans',
    },
    {
      id: 'price',
      name: 'Price',
      kind: 'text',
      x: 32,
      y: 3,
      width: 16,
      height: 4,
      content: '129.00 THB',
      fontSize: 3,
      bold: true,
      locked: false,
      symbology: 'code128',
      fontName: 'Noto Sans',
    },
    {
      id: 'name',
      name: 'Product name',
      kind: 'text',
      x: 3,
      y: 9,
      width: 42,
      height: 4,
      content: 'Product label',
      fontSize: 3,
      bold: false,
      locked: false,
      symbology: 'code128',
      fontName: 'Noto Sans',
    },
    {
      id: 'sku',
      name: 'SKU',
      kind: 'text',
      x: 3,
      y: 14,
      width: 42,
      height: 3,
      content: 'SKU-10042',
      fontSize: 3,
      bold: false,
      locked: false,
      symbology: 'code128',
      fontName: 'Noto Sans',
    },
    {
      id: 'barcode',
      name: 'Barcode',
      kind: 'barcode',
      x: 3,
      y: 19,
      width: 46.17,
      height: 8,
      content: 'SKU-10042',
      fontSize: 3,
      bold: false,
      locked: false,
      symbology: 'code128',
    },
  ],
};

function applyLocalBrowser(doc: LabelDocument, commands: Command[]): LabelDocument {
  const next: LabelDocument = structuredClone(doc);
  for (const c of commands) {
    if (c.op === 'resize') {
      next.width = c.width;
      next.height = c.height;
    } else if (c.op === 'add') {
      next.objects.push(c.object);
    } else if (c.op === 'remove') {
      next.objects = next.objects.filter((o) => o.id !== c.id);
    } else if (c.op === 'update') {
      const target = next.objects.find((o) => o.id === c.id);
      if (target) Object.assign(target, c.changes);
    } else if (c.op === 'setDocumentSettings') {
      next.settings = c.settings;
    } else if (c.op === 'setVariables') {
      next.variables = c.variables;
    } else if (c.op === 'setDataSources') {
      next.dataSources = c.dataSources;
    } else if (c.op === 'setTitle') {
      next.title = c.title;
    }
  }
  return next;
}

let browserPast: LabelDocument[] = [];
let browserFuture: LabelDocument[] = [];
const ACTIVE_DOC_STORAGE_KEY = 'activelable.activeDoc.v1';

function loadPersistedBrowserDoc(fallback: LabelDocument): LabelDocument {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(ACTIVE_DOC_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string' && Array.isArray(parsed.objects)) {
      return parsed as LabelDocument;
    }
  } catch {
    // ignore invalid JSON
  }
  return fallback;
}

function persistBrowserDoc(doc: LabelDocument): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_DOC_STORAGE_KEY, JSON.stringify(doc));
    }
  } catch {
    // ignore quota errors
  }
}

browserDoc = loadPersistedBrowserDoc(browserDoc);

export async function getDocumentState(): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('get_document_state');
  return {
    document: structuredClone(browserDoc),
    canUndo: browserPast.length > 0,
    canRedo: browserFuture.length > 0,
  };
}

export async function executeCommands(commands: Command[]): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('execute_commands', { commands });
  browserPast.push(structuredClone(browserDoc));
  browserFuture = [];
  browserDoc = applyLocalBrowser(browserDoc, commands);
  persistBrowserDoc(browserDoc);
  return getDocumentState();
}

/**
 * Advance the visible document revision only at major checkpoints
 * (save / AI apply / manual checkpoint / restore). Regular edits stay on the
 * same revision but remain individually undoable via `executeCommands`.
 */
export async function bumpDocumentRevision(): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('bump_document_revision');
  const nextRevision = Math.max(1, (browserDoc.revision || 0) + 1);
  browserDoc = { ...browserDoc, revision: nextRevision };
  persistBrowserDoc(browserDoc);
  return getDocumentState();
}

export async function undoDocument(): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('undo_document');
  const prev = browserPast.pop();
  if (prev) {
    const currentRevision = browserDoc.revision;
    browserFuture.push(structuredClone(browserDoc));
    browserDoc = { ...prev, revision: currentRevision };
    persistBrowserDoc(browserDoc);
  }
  return getDocumentState();
}

export async function redoDocument(): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('redo_document');
  const next = browserFuture.pop();
  if (next) {
    const currentRevision = browserDoc.revision;
    browserPast.push(structuredClone(browserDoc));
    browserDoc = { ...next, revision: currentRevision };
    persistBrowserDoc(browserDoc);
  }
  return getDocumentState();
}

export async function resetDocument(): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('reset_document');
  return getDocumentState();
}

export async function loadDocument(doc: LabelDocument): Promise<DocumentStateDto> {
  browserPast = [];
  browserFuture = [];
  browserDoc = structuredClone(doc);
  persistBrowserDoc(browserDoc);
  return getDocumentState();
}

export async function fetchWorkspaceState(): Promise<{
  activeDoc: LabelDocument | null;
  recentJobs: unknown[];
  versionsByDocId?: Record<string, unknown[]>;
} | null> {
  try {
    const res = await fetch(`${AI_API_BASE}/api/workspace`);
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function saveWorkspaceState(payload: {
  activeDoc?: LabelDocument | null;
  recentJobs?: unknown[];
  versionEntry?: unknown;
  versionsForDoc?: { docId: string; versions: unknown[] };
}): Promise<void> {
  try {
    await fetch(`${AI_API_BASE}/api/workspace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // ignore if bridge offline
  }
}

const AI_API_BASE = 'http://127.0.0.1:28172';

async function readBridgeError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // ignore non-JSON body
  }
  return text || `HTTP ${res.status}`;
}

export async function aiPropose(prompt: string, selectedId: string | null): Promise<AiProposal> {
  if (isTauri()) return invoke('ai_propose', { prompt, selectedId });
  const { document: doc } = await getDocumentState();
  const res = await fetch(`${AI_API_BASE}/api/ai/propose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, document: doc, selectedId }),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res));
  }
  return res.json();
}

export async function prepareAiImage(
  imageData: string,
  mimeType: string,
  fileName: string,
): Promise<{ imageData: string; mimeType: string }> {
  if (isTauri()) {
    return { imageData, mimeType };
  }
  const res = await fetch(`${AI_API_BASE}/api/ai/prepare-image`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageData, mimeType, fileName }),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res));
  }
  return res.json();
}

export async function aiProposeReference(
  imageData: string,
  mimeType: string,
  widthMm: number,
  heightMm: number,
  notes?: string,
): Promise<AiProposal> {
  if (isTauri()) {
    return invoke('ai_propose_reference', {
      imageData,
      mimeType,
      widthMm,
      heightMm,
      notes: notes || null,
    });
  }
  const { document: doc } = await getDocumentState();
  const res = await fetch(`${AI_API_BASE}/api/ai/reference`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      document: doc,
      imageData,
      mimeType,
      widthMm,
      heightMm,
      notes: notes || null,
    }),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res));
  }
  return res.json();
}

export async function setAiConfig(config: AiProviderConfig | null): Promise<AiStatusDto> {
  if (isTauri()) return invoke('set_ai_config', { config });
  const res = await fetch(`${AI_API_BASE}/api/ai/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res));
  }
  return res.json();
}

export async function getAiStatus(): Promise<AiStatusDto> {
  if (isTauri()) return invoke('get_ai_status');
  try {
    const res = await fetch(`${AI_API_BASE}/api/ai/status`);
    if (!res.ok) return { configured: false };
    return res.json();
  } catch {
    return { configured: false };
  }
}

export async function fetchAiModels(endpoint: string, apiKey: string): Promise<string[]> {
  const res = await fetch(`${AI_API_BASE}/api/ai/models`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, apiKey }),
  });
  if (!res.ok) throw new Error(await readBridgeError(res));
  const data = await res.json();
  return Array.isArray(data?.models) ? data.models : [];
}

export async function startGeminiOAuth(): Promise<{
  completed: boolean;
  authUrl?: string | null;
  error?: string | null;
  status: AiStatusDto;
}> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/gemini/start`, { method: 'POST' });
  if (!res.ok) throw new Error(await readBridgeError(res));
  return res.json();
}

export async function pollGeminiOAuth(): Promise<{
  completed: boolean;
  authUrl?: string | null;
  error?: string | null;
  status: AiStatusDto;
}> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/gemini/poll`);
  if (!res.ok) throw new Error(await readBridgeError(res));
  return res.json();
}

export async function startOpenAiOAuth(): Promise<{ authUrl: string; state: string }> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/openai/start`, { method: 'POST' });
  if (!res.ok) throw new Error(await readBridgeError(res));
  return res.json();
}

export async function pollOpenAiOAuth(): Promise<{
  completed: boolean;
  error?: string | null;
  status: AiStatusDto;
}> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/openai/poll`);
  if (!res.ok) throw new Error(await readBridgeError(res));
  return res.json();
}

export async function importLocalAiAuth(): Promise<AiStatusDto> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/import-local`, { method: 'POST' });
  if (!res.ok) throw new Error(await readBridgeError(res));
  return res.json();
}

export async function logoutAiAuth(): Promise<AiStatusDto> {
  const res = await fetch(`${AI_API_BASE}/api/ai/auth/logout`, { method: 'POST' });
  if (!res.ok) return { configured: false };
  return res.json();
}

export interface OsPrinterInfo {
  name: string;
  status: string;
  online: boolean;
  statusReason?: string;
  isDefault: boolean;
}

export interface OsPrinterDiscoveryResult {
  printers: OsPrinterInfo[];
  bridgeConnected: boolean;
}

export async function discoverOsPrinters(): Promise<OsPrinterDiscoveryResult> {
  try {
    const res = await fetch(`${AI_API_BASE}/api/printers`);
    if (!res.ok) return { printers: [], bridgeConnected: false };
    const raw = await res.json();
    if (!Array.isArray(raw)) return { printers: [], bridgeConnected: true };
    const printers: OsPrinterInfo[] = raw
      .map((item) => {
        if (typeof item === 'string') {
          return { name: item, status: 'online', online: true, isDefault: false };
        }
        if (item && typeof item === 'object' && typeof item.name === 'string') {
          const status = typeof item.status === 'string' ? item.status : 'online';
          const online =
            typeof item.online === 'boolean'
              ? item.online
              : status !== 'offline' && status !== 'disabled';
          return {
            name: item.name,
            status,
            online,
            statusReason: typeof item.statusReason === 'string' ? item.statusReason : undefined,
            isDefault: Boolean(item.is_default ?? item.isDefault),
          };
        }
        return null;
      })
      .filter((x): x is OsPrinterInfo => x !== null);
    return { printers, bridgeConnected: true };
  } catch {
    return { printers: [], bridgeConnected: false };
  }
}

export async function listOsPrinters(): Promise<string[]> {
  const { printers } = await discoverOsPrinters();
  return printers.map((p) => p.name);
}

export interface NativePrintPayload {
  document: LabelDocument;
  language: 'zpl' | 'tspl';
  mode: 'native' | 'bitmap';
  transport: 'preview' | 'lan' | 'os_raw';
  host?: string;
  port?: number;
  printerName?: string;
  copies: number;
  darkness: number;
  speed: number;
  gapMm?: number;
  packed1BitBase64?: string;
  grayscaleBase64?: string;
  bitmapWidth?: number;
  bitmapHeight?: number;
}

export interface NativePrintResult {
  ok: boolean;
  language: string;
  mode: string;
  transport: string;
  bytesSent: number;
  commandPreview: string;
  stats?: {
    compression: string;
    inputBytes: number;
    packedBytes: number;
    croppedBytes: number;
    encodedBytes: number;
  };
}

export async function sendNativePrint(payload: NativePrintPayload): Promise<NativePrintResult> {
  const res = await fetch(`${AI_API_BASE}/api/print/native`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res.json();
}

import type { NewPrintRecord, PrintRecord, SupplyAnalyticsReport, SupplySummary } from './types';

const LEDGER_STORAGE_KEY = 'activelabel-print-ledger-v2';

function loadBrowserLedger(): PrintRecord[] {
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveBrowserLedger(records: PrintRecord[]) {
  try {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

function buildBrowserAnalytics(records: PrintRecord[]): SupplyAnalyticsReport {
  const active = records.filter((r) => r.status !== 'failed');
  let totalLabels = 0;
  let totalLabelMeters = 0;
  let estimatedRibbonMeters = 0;

  const sizeMap = new Map<string, { widthMm: number; heightMm: number; jobs: number; labels: number; labelMeters: number }>();
  const mediaMap = new Map<string, { jobs: number; labels: number; labelMeters: number; ribbonMeters: number }>();
  const printerMap = new Map<string, { printerName: string; dpi: number; jobs: number; labels: number }>();
  const dailyMap = new Map<string, { jobs: number; labels: number; labelMeters: number; ribbonMeters: number }>();
  const monthlyMap = new Map<string, { jobs: number; labels: number; labelMeters: number; ribbonMeters: number }>();
  const yearlyMap = new Map<string, { jobs: number; labels: number; labelMeters: number; ribbonMeters: number }>();

  for (const r of active) {
    const m = ((r.heightMm + r.gapMm) * r.copies) / 1000;
    const rib = r.mediaType === 'thermal_transfer' ? m : 0;
    totalLabels += r.copies;
    totalLabelMeters += m;
    estimatedRibbonMeters += rib;

    const sk = `${r.widthMm} × ${r.heightMm} mm`;
    const s = sizeMap.get(sk) ?? { widthMm: r.widthMm, heightMm: r.heightMm, jobs: 0, labels: 0, labelMeters: 0 };
    s.jobs += 1;
    s.labels += r.copies;
    s.labelMeters += m;
    sizeMap.set(sk, s);

    const med = mediaMap.get(r.mediaType) ?? { jobs: 0, labels: 0, labelMeters: 0, ribbonMeters: 0 };
    med.jobs += 1;
    med.labels += r.copies;
    med.labelMeters += m;
    med.ribbonMeters += rib;
    mediaMap.set(r.mediaType, med);

    const pk = `${r.printerName}::${r.dpi}`;
    const pr = printerMap.get(pk) ?? { printerName: r.printerName, dpi: r.dpi, jobs: 0, labels: 0 };
    pr.jobs += 1;
    pr.labels += r.copies;
    printerMap.set(pk, pr);

    const dt = new Date(r.createdAt * 1000);
    const y = String(dt.getFullYear());
    const mo = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const dy = `${mo}-${String(dt.getDate()).padStart(2, '0')}`;

    for (const [map, key] of [
      [dailyMap, dy],
      [monthlyMap, mo],
      [yearlyMap, y],
    ] as const) {
      const p = map.get(key) ?? { jobs: 0, labels: 0, labelMeters: 0, ribbonMeters: 0 };
      p.jobs += 1;
      p.labels += r.copies;
      p.labelMeters += m;
      p.ribbonMeters += rib;
      map.set(key, p);
    }
  }

  const denom = Math.max(1, totalLabels);
  const sortPeriods = (m: Map<string, { jobs: number; labels: number; labelMeters: number; ribbonMeters: number }>) =>
    [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([period, v]) => ({ period, ...v }));

  return {
    summary: {
      totalJobs: active.length,
      totalLabels,
      totalLabelMeters,
      estimatedRibbonMeters,
      bySize: [...sizeMap.entries()]
        .map(([sizeKey, v]) => ({ sizeKey, ...v }))
        .sort((a, b) => b.labels - a.labels),
    },
    daily: sortPeriods(dailyMap).slice(-14),
    monthly: sortPeriods(monthlyMap).slice(-12),
    yearly: sortPeriods(yearlyMap).slice(-5),
    byMedia: [...mediaMap.entries()].map(([mediaType, v]) => ({
      mediaType,
      ...v,
      sharePct: (v.labels / denom) * 100,
    })),
    byPrinter: [...printerMap.values()].sort((a, b) => b.labels - a.labels),
  };
}

export async function recordPrintJob(record: NewPrintRecord, createdAtOverride?: number): Promise<PrintRecord | null> {
  if (isTauri()) {
    const created = await invoke<PrintRecord | null>('record_print_job', { record });
    if (created) enqueuePrintTelemetry(created);
    return created;
  }
  const records = loadBrowserLedger();
  const created: PrintRecord = {
    ...record,
    id: crypto.randomUUID(),
    createdAt: createdAtOverride ?? Math.floor(Date.now() / 1000),
  };
  records.unshift(created);
  saveBrowserLedger(records);
  enqueuePrintTelemetry(created);
  return created;
}

export async function getSupplySummary(): Promise<SupplySummary> {
  if (isTauri()) return invoke('get_supply_summary');
  return buildBrowserAnalytics(loadBrowserLedger()).summary;
}

export async function getSupplyAnalytics(): Promise<SupplyAnalyticsReport> {
  if (isTauri()) return invoke('get_supply_analytics');
  return buildBrowserAnalytics(loadBrowserLedger());
}

export async function getPrintHistory(limit = 50): Promise<PrintRecord[]> {
  if (isTauri()) return invoke('get_print_history', { limit });
  return loadBrowserLedger().slice(0, limit);
}

export async function seedDemoPrintHistory(): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const day = 86400;
  const samples: Array<{ offsetDays: number; rec: NewPrintRecord }> = [
    { offsetDays: 0, rec: { printerName: 'Xprinter XP-365B', widthMm: 50, heightMm: 30, gapMm: 2, copies: 450, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
    { offsetDays: 1, rec: { printerName: 'Zebra ZD421', widthMm: 100, heightMm: 150, gapMm: 3, copies: 180, dpi: 300, mediaType: 'direct_thermal', status: 'spooled' } },
    { offsetDays: 2, rec: { printerName: 'Xprinter XP-365B', widthMm: 50, heightMm: 30, gapMm: 2, copies: 620, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
    { offsetDays: 4, rec: { printerName: 'TSC TE210', widthMm: 80, heightMm: 50, gapMm: 2, copies: 320, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
    { offsetDays: 7, rec: { printerName: 'Xprinter XP-365B', widthMm: 40, heightMm: 20, gapMm: 2, copies: 900, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
    { offsetDays: 35, rec: { printerName: 'Zebra ZD421', widthMm: 100, heightMm: 150, gapMm: 3, copies: 400, dpi: 300, mediaType: 'direct_thermal', status: 'spooled' } },
    { offsetDays: 68, rec: { printerName: 'TSC TE210', widthMm: 50, heightMm: 30, gapMm: 2, copies: 1200, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
    { offsetDays: 380, rec: { printerName: 'Xprinter XP-365B', widthMm: 50, heightMm: 30, gapMm: 2, copies: 2400, dpi: 203, mediaType: 'thermal_transfer', status: 'spooled' } },
  ];
  for (const s of samples) {
    await recordPrintJob(s.rec, now - s.offsetDays * day);
  }
}

import type { DigitalProductPassport } from './types';

function normalizeGtin14Local(gtin: string): string {
  const digits = gtin.trim();
  if (![8, 12, 13, 14].includes(digits.length) || !/^\d+$/.test(digits)) {
    throw new Error('GTIN must be 8, 12, 13, or 14 digits');
  }
  return digits.padStart(14, '0');
}

export async function generateDppLink(dpp: DigitalProductPassport): Promise<string> {
  if (isTauri()) return invoke('generate_dpp_link', { dpp });
  const base = dpp.baseUrl.trim().replace(/\/+$/, '');
  const gtin14 = normalizeGtin14Local(dpp.gtin);
  let uri = `${base}/01/${gtin14}`;
  if (dpp.batch?.trim()) uri += `/10/${dpp.batch.trim()}`;
  if (dpp.serial?.trim()) uri += `/21/${dpp.serial.trim()}`;
  return uri;
}

export async function applyDppLabel(dpp: DigitalProductPassport): Promise<DocumentStateDto> {
  if (isTauri()) return invoke('apply_dpp_label', { dpp });
  const link = await generateDppLink(dpp);
  const gtin14 = normalizeGtin14Local(dpp.gtin);
  browserPast.push(structuredClone(browserDoc));
  browserFuture = [];
  browserDoc = {
    schemaVersion: 1,
    id: `dpp-${Date.now()}`,
    revision: browserDoc.revision + 1,
    title: `DPP - ${dpp.productName}`,
    width: 60,
    height: 40,
    settings: { ...browserDoc.settings },
    objects: [
      { id: 'dpp-border', name: 'Border', kind: 'box', x: 1.5, y: 1.5, width: 57, height: 37, content: '', fontSize: 3, bold: false, locked: false, symbology: 'code128' },
      { id: 'dpp-header', name: 'DPP Header', kind: 'text', x: 3, y: 2.5, width: 36, height: 3, content: 'DIGITAL PRODUCT PASSPORT', fontSize: 2, bold: true, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-product', name: 'Product Name', kind: 'text', x: 3, y: 6.5, width: 35, height: 4.2, content: dpp.productName, fontSize: 3, bold: true, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-mfg', name: 'Manufacturer', kind: 'text', x: 3, y: 11.5, width: 35, height: 3, content: `${dpp.manufacturer} (${dpp.originCountry})`, fontSize: 2, bold: false, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-materials', name: 'Materials', kind: 'text', x: 3, y: 15.5, width: 35, height: 3.2, content: dpp.materials, fontSize: 2.0, bold: false, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-gtin', name: 'GTIN', kind: 'text', x: 3, y: 20, width: 35, height: 3, content: `GTIN: ${gtin14}`, fontSize: 2.0, bold: false, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-carbon', name: 'Carbon Footprint', kind: 'text', x: 3, y: 33.5, width: 54, height: 3, content: dpp.carbonFootprintKg !== undefined ? `CO2e: ${dpp.carbonFootprintKg.toFixed(1)} kg · Scan QR for DPP` : 'Scan QR for Digital Passport', fontSize: 2.0, bold: false, locked: false, symbology: 'code128', fontName: 'Noto Sans' },
      { id: 'dpp-qr', name: 'DPP QR Code', kind: 'barcode', x: 39, y: 6, width: 18, height: 18, content: link, fontSize: 3, bold: false, locked: false, symbology: 'qrcode' },
    ],
  };
  return getDocumentState();
}

export const LOCAL_SERVICE_BASE = 'http://127.0.0.1:47555';

export async function checkLocalServiceHealth(token: string): Promise<{ status: string; offline_ready: boolean } | null> {
  try {
    const res = await fetch(`${LOCAL_SERVICE_BASE}/health`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function exportLocalServiceUsageCsv(token: string): Promise<string | null> {
  try {
    const res = await fetch(`${LOCAL_SERVICE_BASE}/v1/analytics/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return res.text();
  } catch {
    return null;
  }
}
