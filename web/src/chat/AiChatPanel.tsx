import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronUp, ImagePlus, Loader2, Send, Settings, Sparkles, X } from 'lucide-react';
import { NumberField } from '../components/NumberField';
import { prepareAiImage } from '../bridge';
import type { AiProposal, AiStatusDto } from '../types';

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
}

interface AiChatPanelProps {
  aiStatus: AiStatusDto;
  pendingProposal: AiProposal | null;
  onPropose: (prompt: string) => Promise<AiProposal | void>;
  onProposeReference: (
    imageData: string,
    mimeType: string,
    widthMm: number,
    heightMm: number,
    notes?: string,
  ) => Promise<void>;
  onApplyProposal: (proposal: AiProposal) => Promise<void>;
  onRejectProposal: () => void;
  onOpenSettings: () => void;
}

const QUICK_PROMPTS = [
  'จัดบาร์โค้ดตรงกลาง',
  'เพิ่ม Lot',
  'ย้ายราคาไปขวาบน',
  'เปลี่ยนขนาด 60x40',
  'สร้างฉลาก',
];

export const AiChatPanel: React.FC<AiChatPanelProps> = ({
  aiStatus,
  pendingProposal,
  onPropose,
  onProposeReference,
  onApplyProposal,
  onRejectProposal,
  onOpenSettings,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);
  const [expanded, setExpanded] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [refDraft, setRefDraft] = useState<{
    dataUrl: string;
    mimeType: string;
    fileName: string;
    widthMm: number;
    heightMm: number;
  } | null>(null);
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'อยากปรับอะไรบนฉลาก? พิมพ์คำสั่งหรือแนบรูปตัวอย่างฉลากได้เลยครับ',
    },
  ]);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 100) / 10);
    }, 100);
    return () => clearInterval(timer);
  }, [loading]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, pendingProposal]);

  useEffect(() => {
    if (!expanded) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [expanded]);

  const loadImageFile = (file: File) => {
    const isHeic =
      file.type.toLowerCase().includes('heic') ||
      file.type.toLowerCase().includes('heif') ||
      /\.(heic|heif)$/i.test(file.name);
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(file.name);
    if (!isImage) {
      setExpanded(true);
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'error',
          text: `ไม่รองรับไฟล์ "${file.name}" กรุณาใช้ไฟล์รูปภาพ (PNG, JPG, WEBP, HEIC)`,
        },
      ]);
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      let dataUrl = reader.result;
      let mimeType = file.type || (isHeic ? 'image/heic' : 'image/png');
      if (isHeic || file.size > 1_200_000) {
        try {
          const prepared = await prepareAiImage(dataUrl, mimeType, file.name);
          dataUrl = prepared.imageData;
          mimeType = prepared.mimeType;
        } catch (err) {
          setExpanded(true);
          setMessages((prev) => [
            ...prev,
            { id: crypto.randomUUID(), role: 'error', text: String(err) },
          ]);
          return;
        }
      }
      setExpanded(true);
      setRefDraft({
        dataUrl,
        mimeType,
        fileName: file.name || 'pasted-image.png',
        widthMm: 50,
        heightMm: 30,
      });
    };
    reader.readAsDataURL(file);
  };

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const submitPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setPrompt('');
    setExpanded(true);
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'user', text: trimmed }]);
    setLoading(true);
    try {
      const proposal = await onPropose(trimmed);
      if (proposal && proposal.commands.length === 0) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: 'assistant', text: proposal.message },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: 'error', text: String(err) },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`composer ${isDragOver ? 'drag-over' : ''}`}
      ref={composerRef}
      onDragEnter={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDragOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) loadImageFile(file);
      }}
    >
      {isDragOver && (
        <div className="composer-drop-overlay" aria-hidden="true">
          <ImagePlus size={18} />
          <span>วางไฟล์รูปตัวอย่างฉลากที่นี่ (PNG, JPG, WEBP, HEIC)</span>
        </div>
      )}
      {(expanded || pendingProposal || refDraft) && (
        <div className="conversation">
          <div className="chat-heading">
            <h2>
              <Sparkles size={15} />
              <span>AI Assistant</span>
              <span className={`status-pill ${aiStatus.configured ? 'online' : 'demo'}`}>
                {aiStatus.configured ? aiStatus.model || 'Connected' : 'ยังไม่เชื่อมต่อ AI'}
              </span>
            </h2>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="context-prop-btn"
                title="ตั้งค่า AI ที่หน้าหลัก"
                onClick={onOpenSettings}
              >
                <Settings size={14} />
              </button>
              <button
                type="button"
                className="context-prop-btn"
                title="Collapse"
                onClick={() => setExpanded(false)}
              >
                <ChevronDown size={15} />
              </button>
            </div>
          </div>

          {!aiStatus.configured && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 12px',
                margin: '0 0 8px',
                borderRadius: 8,
                background: '#fffbeb',
                border: '1px solid #fcd34d',
                color: '#92400e',
                fontSize: 12,
              }}
            >
              <span>ยังไม่ได้เชื่อมต่อ AI จริง — กรุณาเชื่อมต่อ Google Gemini, OpenAI หรือ Ollama ก่อนใช้งาน</span>
              <button type="button" className="primary" onClick={onOpenSettings} style={{ flexShrink: 0 }}>
                ตั้งค่าเชื่อมต่อ AI
              </button>
            </div>
          )}

          {refDraft && (
            <div className="ai-settings-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img
                  src={refDraft.dataUrl}
                  alt={refDraft.fileName}
                  style={{
                    width: 48,
                    height: 36,
                    objectFit: 'contain',
                    borderRadius: 6,
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    flexShrink: 0,
                  }}
                />
                <div style={{ fontSize: 12, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  ตัวอย่างฉลาก: {refDraft.fileName}
                </div>
              </div>
              <div className="field-grid">
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>กว้างจริง (mm)</span>
                  <NumberField
                    ariaLabel="Reference width (mm)"
                    compact
                    min={10}
                    max={300}
                    value={refDraft.widthMm}
                    onChange={(val) => setRefDraft({ ...refDraft, widthMm: val || 50 })}
                  />
                </div>
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>สูงจริง (mm)</span>
                  <NumberField
                    ariaLabel="Reference height (mm)"
                    compact
                    min={10}
                    max={300}
                    value={refDraft.heightMm}
                    onChange={(val) => setRefDraft({ ...refDraft, heightMm: val || 30 })}
                  />
                </div>
              </div>
              <div className="settings-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    setExpanded(true);
                    setMessages((prev) => [
                      ...prev,
                      {
                        id: crypto.randomUUID(),
                        role: 'user',
                        text: `[แนบรูป ${refDraft.fileName}] ขนาด ${refDraft.widthMm}×${refDraft.heightMm} mm`,
                      },
                    ]);
                    try {
                      await onProposeReference(
                        refDraft.dataUrl,
                        refDraft.mimeType,
                        refDraft.widthMm,
                        refDraft.heightMm,
                        prompt || undefined,
                      );
                      setRefDraft(null);
                    } catch (err) {
                      setMessages((prev) => [
                        ...prev,
                        { id: crypto.randomUUID(), role: 'error', text: String(err) },
                      ]);
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  วิเคราะห์และสร้างฉลาก
                </button>
                <button type="button" onClick={() => setRefDraft(null)}>
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          <div className="messages">
            {messages.map((m) => (
              <div key={m.id} className={`message ${m.role}`}>
                {m.text}
              </div>
            ))}

            {loading && (
              <div className="message thinking" role="status" aria-live="polite">
                <Loader2 size={14} className="spin" />
                <span>
                  {aiStatus.configured
                    ? `กำลังส่งคำสั่งไปยัง ${aiStatus.model || 'AI'} และรอคำตอบ...`
                    : 'กำลังประมวลผลคำสั่งฉลาก...'}
                  {elapsedSec > 0 ? ` (${elapsedSec.toFixed(1)}s)` : ''}
                </span>
              </div>
            )}

            {pendingProposal && (
              <div className="proposal-card">
                <div className="proposal-title">AI Proposal ({pendingProposal.source})</div>
                <div>{pendingProposal.message}</div>
                <ul className="diff-list">
                  {pendingProposal.diff.resized && (
                    <li>
                      Resize: {pendingProposal.diff.resized[0]} × {pendingProposal.diff.resized[1]} mm
                    </li>
                  )}
                  {pendingProposal.diff.added.map((a) => (
                    <li key={a} className="diff-add">+ {a}</li>
                  ))}
                  {pendingProposal.diff.updated.map((u) => (
                    <li key={u} className="diff-upd">~ {u}</li>
                  ))}
                  {pendingProposal.diff.removed.map((r) => (
                    <li key={r} className="diff-rem">- {r}</li>
                  ))}
                </ul>
                {pendingProposal.diff.warnings.length > 0 && (
                  <div className="proposal-warnings">
                    <AlertTriangle size={14} />
                    <div>
                      {pendingProposal.diff.warnings.map((w, i) => (
                        <div key={i}>{w}</div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="proposal-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={async () => {
                      await onApplyProposal(pendingProposal);
                      setMessages((prev) => [
                        ...prev,
                        {
                          id: crypto.randomUUID(),
                          role: 'assistant',
                          text: `Applied: ${pendingProposal.message}`,
                        },
                      ]);
                    }}
                  >
                    <Check size={14} /> Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRejectProposal();
                      setMessages((prev) => [
                        ...prev,
                        { id: crypto.randomUUID(), role: 'assistant', text: 'ยกเลิก Proposal แล้ว' },
                      ]);
                    }}
                  >
                    <X size={14} /> Reject
                  </button>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="suggestions">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={!aiStatus.configured || loading}
                onClick={() => submitPrompt(q)}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt(prompt);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,.png,.jpg,.jpeg,.webp"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            loadImageFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          title="แนบรูปตัวอย่างฉลาก"
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={16} />
        </button>
        <button
          type="button"
          title={expanded ? 'ซ่อนแชท' : 'เปิดแชท AI'}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
        <input
          type="text"
          placeholder={
            aiStatus.configured
              ? 'อยากปรับอะไรบนฉลาก? (เช่น เพิ่ม Lot, 60x40)'
              : 'กรุณาเชื่อมต่อ AI ที่ปุ่มตั้งค่า (Settings) ก่อนใช้งาน'
          }
          value={prompt}
          onFocus={() => setExpanded(true)}
          onChange={(e) => setPrompt(e.target.value)}
          onPaste={(e) => {
            const items = Array.from(e.clipboardData?.items ?? []);
            const imgItem = items.find((item) => item.type.startsWith('image/'));
            const file = imgItem?.getAsFile();
            if (file) {
              e.preventDefault();
              loadImageFile(file);
            }
          }}
          disabled={loading || !aiStatus.configured}
        />
        <button type="submit" className="primary" disabled={loading || !aiStatus.configured || !prompt.trim()}>
          {loading ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
        </button>
      </form>
    </div>
  );
};
