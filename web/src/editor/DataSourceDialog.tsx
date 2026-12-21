import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Database,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { DataSourceConnection, ExternalDataSourceKind } from '../types';
import {
  fetchRestDataSource,
  parseDelimitedText,
  parseJsonRecords,
  querySqliteDataSource,
} from './dataSourceManager';

type SourceCategory = 'file' | 'database' | 'api' | 'paste';

interface DataSourceDialogProps {
  initialTab?: SourceCategory;
  existing?: DataSourceConnection | null;
  onConnect: (ds: DataSourceConnection) => void;
  onClose: () => void;
}

const SOURCE_OPTIONS: {
  id: SourceCategory;
  title: string;
  subtitle: string;
  icon: React.FC<{ size?: number; color?: string }>;
}[] = [
  {
    id: 'file',
    title: 'Local File',
    subtitle: 'CSV, TSV, or JSON file from disk',
    icon: FileSpreadsheet,
  },
  {
    id: 'database',
    title: 'Database (SQLite)',
    subtitle: 'Query a real .db / .sqlite file',
    icon: Database,
  },
  {
    id: 'api',
    title: 'REST API / URL',
    subtitle: 'Fetch live JSON from HTTP endpoint',
    icon: Globe,
  },
  {
    id: 'paste',
    title: 'Paste Table',
    subtitle: 'Paste CSV/TSV rows from Excel/Sheets',
    icon: ClipboardPaste,
  },
];

const WIZARD_STEPS = [
  { num: 1, label: 'Source Type' },
  { num: 2, label: 'Connect & Load' },
  { num: 3, label: 'Preview & Confirm' },
] as const;

export const DataSourceDialog: React.FC<DataSourceDialogProps> = ({
  initialTab = 'file',
  existing = null,
  onConnect,
  onClose,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(existing ? 2 : 1);
  const [sourceType, setSourceType] = useState<SourceCategory>(
    existing
      ? existing.kind === 'sqlite_db'
        ? 'database'
        : existing.kind === 'rest_api'
          ? 'api'
          : existing.kind === 'manual_table'
            ? 'paste'
            : 'file'
      : initialTab,
  );
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<ExternalDataSourceKind>(existing?.kind ?? 'csv_file');
  const [fileName, setFileName] = useState(existing?.fileName ?? '');
  const [dbPath, setDbPath] = useState(existing?.dbPath ?? '');
  const [sqlQuery, setSqlQuery] = useState(existing?.query ?? 'SELECT * FROM ');
  const [endpointUrl, setEndpointUrl] = useState(existing?.endpointUrl ?? '');
  const [pasteText, setPasteText] = useState('');
  const [columns, setColumns] = useState<string[]>(existing?.columns ?? []);
  const [rows, setRows] = useState<Record<string, string>[]>(existing?.rows ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectSourceType = (next: SourceCategory) => {
    setSourceType(next);
    setError(null);
    if (next === 'file') setKind('csv_file');
    else if (next === 'database') setKind('sqlite_db');
    else if (next === 'api') setKind('rest_api');
    else setKind('manual_table');
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const isJson = file.name.toLowerCase().endsWith('.json');
      const parsed = isJson ? parseJsonRecords(text) : parseDelimitedText(text);
      if (parsed.columns.length === 0) {
        throw new Error('No columns or records found in file.');
      }
      setKind(isJson ? 'json_file' : 'csv_file');
      setFileName(file.name);
      if (!name) setName(file.name);
      setColumns(parsed.columns);
      setRows(parsed.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      e.target.value = '';
    }
  };

  const handleRunSqlite = async () => {
    setError(null);
    if (!dbPath.trim() || !sqlQuery.trim()) {
      setError('Please enter both the SQLite database file path and a SELECT query.');
      return;
    }
    setLoading(true);
    try {
      const parsed = await querySqliteDataSource({ dbPath: dbPath.trim(), query: sqlQuery.trim() });
      if (parsed.columns.length === 0) {
        throw new Error('Query returned 0 columns.');
      }
      setKind('sqlite_db');
      if (!name) setName(dbPath.trim().split('/').pop() || 'SQLite Database');
      setColumns(parsed.columns);
      setRows(parsed.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFetchApi = async () => {
    setError(null);
    if (!endpointUrl.trim()) {
      setError('Please enter an HTTP/HTTPS JSON endpoint URL.');
      return;
    }
    setLoading(true);
    try {
      const parsed = await fetchRestDataSource(endpointUrl.trim());
      if (parsed.columns.length === 0) {
        throw new Error('Endpoint returned no JSON array records.');
      }
      setKind('rest_api');
      if (!name) {
        try {
          setName(new URL(endpointUrl.trim()).hostname);
        } catch {
          setName('REST API Source');
        }
      }
      setColumns(parsed.columns);
      setRows(parsed.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleParsePaste = () => {
    setError(null);
    const parsed = parseDelimitedText(pasteText);
    if (parsed.columns.length === 0) {
      setError('Paste at least a header row and one data row (CSV or TSV).');
      return;
    }
    setKind('manual_table');
    if (!name) setName('Pasted Table');
    setColumns(parsed.columns);
    setRows(parsed.rows);
  };

  const handleSave = () => {
    if (columns.length === 0) {
      setError('Please load real data before connecting.');
      return;
    }
    onConnect({
      id: existing?.id ?? `ds-${Date.now()}`,
      name: name.trim() || 'Connected Data Source',
      kind,
      fileName: fileName || undefined,
      dbPath: kind === 'sqlite_db' ? dbPath.trim() : undefined,
      query: kind === 'sqlite_db' ? sqlQuery.trim() : undefined,
      endpointUrl: kind === 'rest_api' ? endpointUrl.trim() : undefined,
      columns,
      rows,
      updatedAt: Date.now(),
    });
  };

  const activeSourceMeta = SOURCE_OPTIONS.find((s) => s.id === sourceType)!;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(15, 23, 42, 0.48)',
        backdropFilter: 'blur(5px)',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-label="Connect Data Source"
        style={{
          width: 'min(720px, 94vw)',
          maxHeight: '90dvh',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 16,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid #e2e8f0',
            background: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Database size={18} color="#008cd2" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', lineHeight: 1.2 }}>
                Connect Data Source
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>
                Step {step} of 3 · {WIZARD_STEPS[step - 1].label}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            style={{ width: 32, height: 32, minHeight: 32, padding: 0 }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Stepper Bar */}
        <div
          style={{
            padding: '10px 20px',
            borderBottom: '1px solid #e2e8f0',
            background: '#ffffff',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 10,
          }}
        >
          {WIZARD_STEPS.map((s) => {
            const done = step > s.num;
            const current = step === s.num;
            return (
              <div
                key={s.num}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: current ? '#f2f9fd' : done ? '#eef7e8' : '#f8fafc',
                  border: `1px solid ${current ? '#9cd4f0' : done ? '#b8de9b' : '#e2e8f0'}`,
                }}
              >
                <span
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 999,
                    background: current ? '#008cd2' : done ? '#6eb43f' : '#cbd5e1',
                    color: '#ffffff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {done ? <Check size={12} /> : s.num}
                </span>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: current || done ? 600 : 500,
                    color: current ? '#006ca8' : done ? '#4d8e2b' : '#64748b',
                  }}
                >
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {step === 1 && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
                Select where your data comes from
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                {SOURCE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = sourceType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectSourceType(opt.id)}
                      style={{
                        height: 'auto',
                        minHeight: 76,
                        padding: '12px 14px',
                        borderRadius: 10,
                        border: `1.5px solid ${active ? '#008cd2' : '#e2e8f0'}`,
                        background: active ? '#f2f9fd' : '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 8,
                            background: active ? '#e8f5fc' : '#f1f5f9',
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Icon size={18} color={active ? '#008cd2' : '#64748b'} />
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: active ? '#006ca8' : '#0f172a' }}>
                            {opt.title}
                          </div>
                          <div style={{ fontSize: 11.5, fontWeight: 400, color: '#64748b', marginTop: 2 }}>
                            {opt.subtitle}
                          </div>
                        </div>
                      </div>
                      {active && <CheckCircle2 size={16} color="#008cd2" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
                Configure {activeSourceMeta.title}
              </div>

              {sourceType === 'file' && (
                <div
                  style={{
                    border: '1.5px dashed #cbd5e1',
                    borderRadius: 10,
                    padding: 18,
                    background: '#f8fafc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
                      {fileName ? `Loaded: ${fileName}` : 'Choose a real .csv, .tsv, or .json file'}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                      {columns.length > 0
                        ? `${rows.length} rows · ${columns.length} columns parsed`
                        : 'First row headers become bindable fields.'}
                    </div>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.json"
                    style={{ display: 'none' }}
                    onChange={handleFilePick}
                  />
                  <button type="button" className="btn-primary" onClick={() => fileRef.current?.click()}>
                    <Upload size={14} /> Choose File...
                  </button>
                </div>
              )}

              {sourceType === 'database' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 500, color: '#475569' }}>
                    <span>SQLite Database File Path (.db / .sqlite)</span>
                    <input
                      type="text"
                      placeholder="/Users/.../database.db"
                      value={dbPath}
                      onChange={(e) => setDbPath(e.target.value)}
                      style={{
                        height: 34,
                        border: '1px solid #cbd5e1',
                        borderRadius: 7,
                        padding: '0 10px',
                        fontSize: 12.5,
                      }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 500, color: '#475569' }}>
                    <span>Read-Only SQL Query (SELECT / PRAGMA)</span>
                    <textarea
                      rows={3}
                      placeholder="SELECT * FROM products LIMIT 100"
                      value={sqlQuery}
                      onChange={(e) => setSqlQuery(e.target.value)}
                      style={{
                        border: '1px solid #cbd5e1',
                        borderRadius: 7,
                        padding: 8,
                        fontSize: 12,
                        fontFamily: 'ui-monospace, monospace',
                      }}
                    />
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button type="button" className="btn-primary" onClick={handleRunSqlite} disabled={loading}>
                      <RefreshCw size={13} /> {loading ? 'Querying...' : 'Run SQL Query'}
                    </button>
                    {columns.length > 0 && (
                      <span style={{ fontSize: 12, color: '#4d8e2b', fontWeight: 600 }}>
                        Loaded {rows.length} rows · {columns.length} columns
                      </span>
                    )}
                  </div>
                </div>
              )}

              {sourceType === 'api' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 500, color: '#475569' }}>
                    <span>JSON REST Endpoint URL</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="url"
                        value={endpointUrl}
                        onChange={(e) => setEndpointUrl(e.target.value)}
                        placeholder="https://..."
                        style={{
                          flex: 1,
                          height: 34,
                          border: '1px solid #cbd5e1',
                          borderRadius: 7,
                          padding: '0 10px',
                          fontSize: 12.5,
                        }}
                      />
                      <button type="button" className="btn-primary" onClick={handleFetchApi} disabled={loading}>
                        <Globe size={13} /> {loading ? 'Fetching...' : 'Fetch JSON'}
                      </button>
                    </div>
                  </label>
                  {columns.length > 0 && (
                    <span style={{ fontSize: 12, color: '#4d8e2b', fontWeight: 600 }}>
                      Loaded {rows.length} rows · {columns.length} columns
                    </span>
                  )}
                </div>
              )}

              {sourceType === 'paste' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 500, color: '#475569' }}>
                    <span>Paste CSV or Tab-Separated Table Data (header row + data rows)</span>
                    <textarea
                      rows={5}
                      placeholder={'sku,product_name,price\nSKU-001,Matcha 250g,290.00'}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      style={{
                        border: '1px solid #cbd5e1',
                        borderRadius: 7,
                        padding: 8,
                        fontSize: 12,
                        fontFamily: 'ui-monospace, monospace',
                      }}
                    />
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button type="button" className="btn-primary" onClick={handleParsePaste}>
                      Parse Table Data
                    </button>
                    {columns.length > 0 && (
                      <span style={{ fontSize: 12, color: '#4d8e2b', fontWeight: 600 }}>
                        Parsed {rows.length} rows · {columns.length} columns
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 500, color: '#475569' }}>
                <span>Connection Name</span>
                <input
                  type="text"
                  placeholder="e.g. Warehouse Products"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{
                    height: 34,
                    border: '1px solid #cbd5e1',
                    borderRadius: 7,
                    padding: '0 10px',
                    fontSize: 12.5,
                  }}
                />
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: '#475569' }}>
                <strong>Data Preview ({rows.length} rows · {columns.length} columns)</strong>
                <span style={{ color: '#4d8e2b', fontWeight: 600 }}>Ready to bind</span>
              </div>
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      {columns.map((col) => (
                        <th key={col} style={{ padding: '6px 9px', textAlign: 'left', color: '#334155', fontWeight: 600 }}>
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 6).map((r, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        {columns.map((col) => (
                          <td key={col} style={{ padding: '6px 9px', color: '#0f172a', whiteSpace: 'nowrap' }}>
                            {r[col]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer Wizard Navigation */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <button type="button" onClick={onClose}>Cancel</button>
          <div style={{ display: 'flex', gap: 8 }}>
            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
              >
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {step === 1 && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setError(null);
                  setStep(2);
                }}
              >
                Next <ArrowRight size={14} />
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                className="btn-primary"
                disabled={columns.length === 0}
                onClick={() => {
                  setError(null);
                  setStep(3);
                }}
              >
                Next: Preview <ArrowRight size={14} />
              </button>
            )}
            {step === 3 && (
              <button type="button" className="btn-primary" onClick={handleSave} disabled={columns.length === 0}>
                <Check size={14} /> Connect Data Source
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
