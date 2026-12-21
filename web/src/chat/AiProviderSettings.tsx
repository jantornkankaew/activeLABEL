import React, { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Info, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { fetchAiModels } from '../bridge';
import { SelectField } from '../components/SelectField';
import type { AiProviderConfig, AiStatusDto } from '../types';

type ProviderPreset = 'gemini' | 'openai' | 'ollama';

interface ModelCatalogItem {
  id: string;
  tier: string;
  costSummary: string;
  bestFor: string;
}

const MODEL_CATALOG: Record<string, ModelCatalogItem> = {
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    tier: 'ประหยัดสุด / Free Tier',
    costSummary: 'มีโควต้าฟรี (Paid ~\$0.075 / 1M input tokens · ~0.003 บ./คำสั่ง)',
    bestFor: 'คำสั่งปรับข้อความ จัดวาง และสร้างฉลากทั่วไป (เร็วมาก)',
  },
  'gemini-3.5-flash': {
    id: 'gemini-3.5-flash',
    tier: 'สมดุล · แนะนำสำหรับอ่านรูป',
    costSummary: 'มีโควต้าฟรี (Paid ~\$0.30 / 1M input tokens · ~0.01 บ./คำสั่ง)',
    bestFor: 'งานวิเคราะห์รูปตัวอย่างฉลาก และคำสั่งซับซ้อน',
  },
  'gemini-2.5-pro': {
    id: 'gemini-2.5-pro',
    tier: 'แม่นยำสูงสุด',
    costSummary: '~\$1.25 / 1M input tokens (~0.05 บ./คำสั่ง)',
    bestFor: 'ฉลากที่ต้องคำนวณ/จัดโครงสร้างซับซ้อนหลายชั้น',
  },
  'gpt-4o-mini': {
    id: 'gpt-4o-mini',
    tier: 'ประหยัด · แนะนำ',
    costSummary: '~\$0.15 / 1M input tokens (~0.006 บ./คำสั่ง)',
    bestFor: 'งานออกแบบและแก้ไขฉลากทั่วไป รวดเร็วและคุ้มค่า',
  },
  'gpt-4.1-mini': {
    id: 'gpt-4.1-mini',
    tier: 'สมดุลรุ่นใหม่',
    costSummary: '~\$0.40 / 1M input tokens (~0.015 บ./คำสั่ง)',
    bestFor: 'คำสั่งหลายขั้นตอนและการอ่านรูปตัวอย่างฉลาก',
  },
  'gpt-4o': {
    id: 'gpt-4o',
    tier: 'คุณภาพสูง',
    costSummary: '~\$2.50 / 1M input tokens (~0.10 บ./คำสั่ง)',
    bestFor: 'งานวิเคราะห์ภาพตัวอย่างฉลากความละเอียดสูง',
  },
  'llama3.2': {
    id: 'llama3.2',
    tier: 'ฟรี 100% (ในเครื่อง)',
    costSummary: 'ไม่มีค่าใช้จ่าย (รันบนเครื่องของคุณเอง · Offline)',
    bestFor: 'งานคำสั่งฉลากพื้นฐานแบบเป็นส่วนตัวและไม่เสียค่า API',
  },
  'qwen2.5': {
    id: 'qwen2.5',
    tier: 'ฟรี 100% (ในเครื่อง)',
    costSummary: 'ไม่มีค่าใช้จ่าย (รันบนเครื่องของคุณเอง · Offline)',
    bestFor: 'รองรับภาษาไทย/อังกฤษได้ดีในเครื่อง',
  },
  gemma3: {
    id: 'gemma3',
    tier: 'ฟรี 100% (ในเครื่อง)',
    costSummary: 'ไม่มีค่าใช้จ่าย (รันบนเครื่องของคุณเอง · Offline)',
    bestFor: 'โมเดลขนาดเบาจาก Google สำหรับรันในเครื่อง',
  },
};

const PROVIDER_PRESETS: Record<
  ProviderPreset,
  {
    label: string;
    endpoint: string;
    model: string;
    suggestedModels: string[];
    needsKey: boolean;
    keyHint: string;
  }
> = {
  gemini: {
    label: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-pro'],
    needsKey: true,
    keyHint: 'วาง Gemini API Key (AIza...) — สร้างฟรีได้ที่ aistudio.google.com',
  },
  openai: {
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    needsKey: true,
    keyHint: 'วาง OpenAI API Key (sk-...)',
  },
  ollama: {
    label: 'Ollama (ในเครื่อง)',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    model: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5', 'gemma3'],
    needsKey: false,
    keyHint: 'ใช้งาน AI ในเครื่องผ่าน Ollama (ไม่ต้องใช้ API Key · ฟรี 100%)',
  },
};

function detectPreset(endpoint?: string | null): ProviderPreset {
  const ep = String(endpoint || '').toLowerCase();
  if (ep.includes('localhost') || ep.includes('127.0.0.1')) return 'ollama';
  if (ep.includes('openai.com')) return 'openai';
  return 'gemini';
}

interface AiProviderSettingsProps {
  aiStatus: AiStatusDto;
  onSaveConfig: (config: AiProviderConfig | null) => Promise<void>;
}

/**
 * Shared AI provider configuration card displayed on the Home Settings screen.
 */
export const AiProviderSettings: React.FC<AiProviderSettingsProps> = ({
  aiStatus,
  onSaveConfig,
}) => {
  const initialPreset = detectPreset(aiStatus.endpoint);
  const [provider, setProvider] = useState<ProviderPreset>(initialPreset);
  const [endpoint, setEndpoint] = useState(
    aiStatus.endpoint || PROVIDER_PRESETS[initialPreset].endpoint,
  );
  const [model, setModel] = useState(
    aiStatus.model || PROVIDER_PRESETS[initialPreset].model,
  );
  const [availableModels, setAvailableModels] = useState<string[]>(
    PROVIDER_PRESETS[initialPreset].suggestedModels,
  );
  const [loadingModels, setLoadingModels] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const activeProviderLabel = PROVIDER_PRESETS[detectPreset(aiStatus.endpoint)].label;
  const modelOptions = Array.from(new Set([model, ...availableModels].filter(Boolean))).map((m) => {
    const info = MODEL_CATALOG[m];
    return {
      value: m,
      label: info ? `${m} — ${info.tier}` : m,
    };
  });
  const selectedModelInfo = MODEL_CATALOG[model];

  return (
    <div
      className="cloud-banner"
      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={15} color="#008CD2" />
            <span>AI Assistant Connection</span>
          </strong>
          <p style={{ marginTop: 4 }}>
            เชื่อมต่อผู้ให้บริการ AI สำหรับช่วยออกแบบและแก้ไขฉลากอัตโนมัติ (Key เก็บในหน่วยความจำเครื่องเท่านั้น)
          </p>
        </div>
        <span
          className={`pill-badge ${aiStatus.configured ? 'pill-emerald' : ''}`}
          style={
            aiStatus.configured
              ? undefined
              : { background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600 }
          }
        >
          {aiStatus.configured ? `เชื่อมต่อแล้ว · ${aiStatus.model || 'Model'}` : 'ยังไม่เชื่อมต่อ AI'}
        </span>
      </div>

      {aiStatus.configured ? (
        <div className="ai-connected-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle2 size={20} color="#6EB43F" />
            <div style={{ display: 'grid', gap: 2 }}>
              <strong style={{ fontSize: 13, color: '#14532d' }}>
                เชื่อมต่อสำเร็จพร้อมใช้งาน · {activeProviderLabel} ({aiStatus.model})
              </strong>
              <span style={{ fontSize: 12, color: '#166534' }}>
                ทดสอบการเชื่อมต่อผ่านแล้ว
                {typeof aiStatus.latencyMs === 'number' ? ` (${aiStatus.latencyMs} ms)` : ''}
                {aiStatus.maskedKey ? ` · Key: ${aiStatus.maskedKey}` : ''}
              </span>
              <span style={{ fontSize: 11.5, color: '#15803d', marginTop: 2 }}>
                ใช้งานได้ทีละ 1 ผู้ให้บริการ — หากต้องการเปลี่ยนผู้ให้บริการหรือ Model กรุณากด “ตัดการเชื่อมต่อ” ก่อน
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setApiKey('');
              setBusy(true);
              setNotice(null);
              try {
                await onSaveConfig(null);
                setNotice({ kind: 'info', text: 'ตัดการเชื่อมต่อแล้ว สามารถเลือกผู้ให้บริการใหม่ได้ทันที' });
              } finally {
                setBusy(false);
              }
            }}
          >
            ตัดการเชื่อมต่อ
          </button>
        </div>
      ) : (
        <>
          <div className="segmented-tabs" role="tablist" aria-label="AI Provider" style={{ alignSelf: 'flex-start' }}>
            {(Object.keys(PROVIDER_PRESETS) as ProviderPreset[]).map((key) => {
              const item = PROVIDER_PRESETS[key];
              const isSelected = provider === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`segmented-tab ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    setProvider(key);
                    setEndpoint(item.endpoint);
                    setModel(item.model);
                    setAvailableModels(item.suggestedModels);
                    setNotice(null);
                  }}
                >
                  {isSelected && <Check size={14} strokeWidth={2.5} />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {PROVIDER_PRESETS[provider].needsKey ? (
            <label className="field-stack" style={{ maxWidth: 480 }}>
              <span>API Key ({PROVIDER_PRESETS[provider].label})</span>
              <input
                type="password"
                placeholder={provider === 'gemini' ? 'AIza...' : 'sk-...'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <span style={{ fontSize: 12, color: '#64748b' }}>
                {PROVIDER_PRESETS[provider].keyHint}
              </span>
            </label>
          ) : (
            <div style={{ fontSize: 12, color: '#475569' }}>
              {PROVIDER_PRESETS[provider].keyHint}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 420px) auto', gap: 10, alignItems: 'end', maxWidth: 620 }}>
            <div className="field-stack">
              <span>เลือก Model</span>
              <SelectField
                ariaLabel="AI Model"
                value={model}
                options={modelOptions}
                onChange={(val) => setModel(val)}
              />
            </div>
            <button
              type="button"
              disabled={loadingModels || busy}
              onClick={async () => {
                setLoadingModels(true);
                setNotice(null);
                try {
                  const list = await fetchAiModels(endpoint.trim(), apiKey.trim());
                  if (list.length === 0) {
                    setNotice({ kind: 'error', text: 'ไม่พบรายชื่อ Model จากผู้ให้บริการ' });
                  } else {
                    setAvailableModels(list);
                    if (!list.includes(model)) setModel(list[0]);
                    setNotice({ kind: 'info', text: `โหลดรายชื่อ Model สำเร็จ (${list.length} โมเดล)` });
                  }
                } catch (err) {
                  setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
                } finally {
                  setLoadingModels(false);
                }
              }}
            >
              <RefreshCw size={13} />
              <span>{loadingModels ? 'กำลังโหลด...' : 'ดึงรายชื่อ Model จาก Key'}</span>
            </button>
          </div>

          {selectedModelInfo && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 8,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                maxWidth: 620,
                fontSize: 12,
                color: '#334155',
              }}
            >
              <Info size={15} color="#008CD2" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ display: 'grid', gap: 2 }}>
                <div>
                  <strong>ค่าใช้จ่าย ({selectedModelInfo.tier}):</strong> {selectedModelInfo.costSummary}
                </div>
                <div style={{ color: '#64748b' }}>
                  เหมาะสำหรับ: {selectedModelInfo.bestFor}
                </div>
              </div>
            </div>
          )}

          <div>
            <button
              type="button"
              style={{ minHeight: 30, fontSize: 12 }}
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced ? 'ซ่อน Endpoint' : 'ตั้งค่า Endpoint ขั้นสูง'}
            </button>
          </div>

          {showAdvanced && (
            <label className="field-stack" style={{ maxWidth: 480 }}>
              <span>Endpoint</span>
              <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
            </label>
          )}
        </>
      )}

      {notice && notice.kind === 'error' && (
        <div className="ai-error-banner" role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{notice.text}</span>
        </div>
      )}

      {notice && notice.kind === 'info' && (
        <div style={{ fontSize: 12, color: '#008CD2', fontWeight: 600 }}>
          {notice.text}
        </div>
      )}

      {!aiStatus.configured && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              const needsKey = PROVIDER_PRESETS[provider].needsKey;
              if (needsKey && !apiKey.trim()) {
                setNotice({ kind: 'error', text: 'กรุณากรอก API Key ก่อนกดเชื่อมต่อ' });
                return;
              }
              setBusy(true);
              setNotice(null);
              try {
                const targetModel = model.trim() || PROVIDER_PRESETS[provider].model;
                await onSaveConfig({
                  endpoint: endpoint.trim(),
                  model: targetModel,
                  apiKey: apiKey.trim(),
                });
                setApiKey('');
                setNotice({ kind: 'info', text: `เชื่อมต่อ ${PROVIDER_PRESETS[provider].label} (${targetModel}) สำเร็จ` });
              } catch (err) {
                setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? (
              <>
                <Loader2 size={14} className="spin" />
                <span>กำลังทดสอบการเชื่อมต่อ...</span>
              </>
            ) : (
              <span>เชื่อมต่อและทดสอบ</span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
