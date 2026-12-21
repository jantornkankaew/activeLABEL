import type { PrintRecord } from './types';

const DEVICE_ID_KEY = 'activelabel.device_id.v1';
const SETTINGS_KEY = 'activelabel.telemetry.settings.v1';
const OUTBOX_KEY = 'activelabel.telemetry.outbox.v1';
const META_KEY = 'activelabel.telemetry.meta.v1';
const MAX_OUTBOX = 2000;

export interface TelemetrySettings {
  enabled: boolean;
  endpoint: string;
  customerId: string;
  customerName: string;
}

/**
 * Strictly minimized statistical print event (allowlist per MASTER_PLAN.md §7).
 * Never contains label text, barcodes, serials, EPC/TID, images, rasters, or internal IPs.
 */
export interface TelemetryPrintEvent {
  eventId: string;
  customerId: string;
  customerName: string;
  deviceId: string;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  copies: number;
  dpi: number;
  mediaType: string;
  printerModel: string;
  status: string;
  createdAt: number;
}

export interface TelemetryStatus {
  settings: TelemetrySettings;
  deviceId: string;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
}

function getDefaultEndpoint(): string {
  if (typeof window !== 'undefined' && window.location) {
    const h = window.location.hostname;
    if (h && h !== '127.0.0.1' && h !== 'localhost') {
      return window.location.origin;
    }
  }
  return 'http://127.0.0.1:4180';
}

const DEFAULT_SETTINGS: TelemetrySettings = {
  enabled: true,
  endpoint: getDefaultEndpoint(),
  customerId: 'unassigned',
  customerName: 'Unassigned',
};

let flushInFlight: Promise<void> | null = null;

export function getAnonymousDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing;
    const created = `dev-${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'dev-ephemeral';
  }
}

export function getTelemetrySettings(): TelemetrySettings {
  const defaultEp = getDefaultEndpoint();
  const isProdOrigin = defaultEp !== 'http://127.0.0.1:4180';
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, endpoint: defaultEp };
    const parsed = JSON.parse(raw) as Partial<TelemetrySettings>;
    let ep =
      typeof parsed.endpoint === 'string' && parsed.endpoint.trim()
        ? parsed.endpoint.trim().replace(/\/+$/, '')
        : defaultEp;
    if (
      isProdOrigin &&
      (ep === 'http://127.0.0.1:4180' || ep === 'http://localhost:4180')
    ) {
      ep = defaultEp;
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      endpoint: ep,
      customerId:
        typeof parsed.customerId === 'string' && parsed.customerId.trim()
          ? parsed.customerId.trim()
          : DEFAULT_SETTINGS.customerId,
      customerName:
        typeof parsed.customerName === 'string' && parsed.customerName.trim()
          ? parsed.customerName.trim()
          : DEFAULT_SETTINGS.customerName,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, endpoint: defaultEp };
  }
}

export function saveTelemetrySettings(patch: Partial<TelemetrySettings>): TelemetrySettings {
  const next: TelemetrySettings = {
    ...getTelemetrySettings(),
    ...patch,
  };
  next.endpoint = (next.endpoint || DEFAULT_SETTINGS.endpoint).trim().replace(/\/+$/, '');
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function loadOutbox(): TelemetryPrintEvent[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOutbox(items: TelemetryPrintEvent[]): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items.slice(-MAX_OUTBOX)));
  } catch {
    // ignore storage errors
  }
}

function loadMeta(): { lastSyncedAt: number | null; lastError: string | null } {
  try {
    const raw = localStorage.getItem(META_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return { lastSyncedAt: null, lastError: null };
  }
}

function saveMeta(meta: { lastSyncedAt: number | null; lastError: string | null }): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function buildAllowlistedEvent(record: PrintRecord): TelemetryPrintEvent {
  const safeModel =
    String(record.printerName || 'Generic Thermal')
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '')
      .trim()
      .slice(0, 64) || 'Generic Thermal';

  const settings = getTelemetrySettings();
  return {
    eventId: record.id || crypto.randomUUID(),
    customerId: settings.customerId || 'unassigned',
    customerName: settings.customerName || settings.customerId || 'Unassigned',
    deviceId: getAnonymousDeviceId(),
    widthMm: Number(record.widthMm) || 0,
    heightMm: Number(record.heightMm) || 0,
    gapMm: Number(record.gapMm) || 0,
    copies: Math.max(1, Math.round(Number(record.copies) || 1)),
    dpi: Math.max(72, Math.round(Number(record.dpi) || 203)),
    mediaType: String(record.mediaType || 'unknown'),
    printerModel: safeModel,
    status: String(record.status || 'spooled'),
    createdAt: Number(record.createdAt) || Math.floor(Date.now() / 1000),
  };
}

export function enqueuePrintTelemetry(record: PrintRecord): void {
  const settings = getTelemetrySettings();
  if (!settings.enabled) return;

  const event = buildAllowlistedEvent(record);
  const outbox = loadOutbox();
  if (!outbox.some((e) => e.eventId === event.eventId)) {
    outbox.push(event);
    saveOutbox(outbox);
  }
  void flushTelemetryOutbox();
}

export function flushTelemetryOutbox(): Promise<void> {
  if (flushInFlight) return flushInFlight;
  flushInFlight = (async () => {
    const settings = getTelemetrySettings();
    if (!settings.enabled || !settings.endpoint) return;

    const outbox = loadOutbox();
    if (outbox.length === 0) return;

    const batch = outbox.slice(0, 100);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${settings.endpoint}/api/print-events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: batch }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        saveMeta({ ...loadMeta(), lastError: `HTTP ${res.status}` });
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { acceptedIds?: string[] };
      const done = new Set(Array.isArray(data.acceptedIds) ? data.acceptedIds : batch.map((e) => e.eventId));
      const remaining = loadOutbox().filter((e) => !done.has(e.eventId));
      saveOutbox(remaining);
      saveMeta({ lastSyncedAt: Math.floor(Date.now() / 1000), lastError: null });
    } catch {
      // Silent failure: keep events queued offline for later retry without interrupting printing
      saveMeta({ ...loadMeta(), lastError: 'offline' });
    }
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}

export function getTelemetryStatus(): TelemetryStatus {
  const meta = loadMeta();
  return {
    settings: getTelemetrySettings(),
    deviceId: getAnonymousDeviceId(),
    pendingCount: loadOutbox().length,
    lastSyncedAt: meta.lastSyncedAt,
    lastError: meta.lastError,
  };
}
