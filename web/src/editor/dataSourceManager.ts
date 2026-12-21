/**
 * Parse RFC-4180 CSV or TSV text into columns and string-keyed rows.
 */
export function parseDelimitedText(text: string): {
  columns: string[];
  rows: Record<string, string>[];
} {
  const trimmed = text.trim();
  if (!trimmed) return { columns: [], rows: [] };

  const firstLine = trimmed.split(/\r?\n/)[0] ?? '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const parsedLines: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      parsedLines.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      parsedLines.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  parsedLines.push(row);

  const nonEmpty = parsedLines.filter((r) => r.some((c) => c.length > 0));
  if (nonEmpty.length === 0) return { columns: [], rows: [] };

  const columns = nonEmpty[0].map((col, idx) => col || `Column_${idx + 1}`);
  const rows = nonEmpty.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    columns.forEach((col, i) => {
      obj[col] = cols[i] ?? '';
    });
    return obj;
  });

  return { columns, rows };
}

/**
 * Parse a JSON string (array of objects or { data/rows/items: [...] }) into columns & rows.
 */
export function parseJsonRecords(text: string): {
  columns: string[];
  rows: Record<string, string>[];
} {
  const parsed = JSON.parse(text);
  const arr: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.rows)
      ? parsed.rows
      : Array.isArray(parsed?.data)
        ? parsed.data
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [];

  const colSet = new Set<string>();
  const rows: Record<string, string>[] = [];

  for (const item of arr) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec: Record<string, string> = {};
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      colSet.add(k);
      rec[k] = v === null || v === undefined ? '' : String(v);
    }
    rows.push(rec);
  }

  return { columns: Array.from(colSet), rows };
}

const BRIDGE_BASE = 'http://127.0.0.1:28172';

export async function querySqliteDataSource(params: {
  dbPath: string;
  query: string;
}): Promise<{ columns: string[]; rows: Record<string, string>[] }> {
  const res = await fetch(`${BRIDGE_BASE}/api/datasource/sqlite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `SQLite query failed (${res.status})`);
  }
  return { columns: data.columns ?? [], rows: data.rows ?? [] };
}

export async function fetchRestDataSource(endpointUrl: string): Promise<{
  columns: string[];
  rows: Record<string, string>[];
}> {
  // Try direct browser fetch first; fallback to local bridge proxy if CORS blocks
  try {
    const res = await fetch(endpointUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return parseJsonRecords(text);
  } catch {
    const res = await fetch(`${BRIDGE_BASE}/api/datasource/http`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: endpointUrl }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Failed to fetch ${endpointUrl}`);
    }
    return parseJsonRecords(typeof data.body === 'string' ? data.body : JSON.stringify(data));
  }
}
