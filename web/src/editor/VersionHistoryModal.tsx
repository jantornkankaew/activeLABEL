import React from 'react';
import { History, RotateCcw, Save, Sparkles, User, X } from 'lucide-react';
import type { LabelVersionEntry } from '../types';

interface VersionHistoryModalProps {
  docTitle: string;
  currentRevision: number;
  authorName: string;
  versions: LabelVersionEntry[];
  onChangeAuthorName: (name: string) => void;
  onCreateCheckpoint?: () => void | Promise<void>;
  onRestoreVersion: (entry: LabelVersionEntry) => void;
  onClose: () => void;
}

/**
 * Version History & Revision Control modal showing who edited each revision and allowing 1-click restore.
 */
export const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({
  docTitle,
  currentRevision,
  authorName,
  versions,
  onChangeAuthorName,
  onCreateCheckpoint,
  onRestoreVersion,
  onClose,
}) => {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Version History"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.35)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 90,
        padding: 16,
      }}
    >
      <div
        className="modal-card-enter"
        style={{
          width: 'min(640px, 100%)',
          maxHeight: '82vh',
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={18} color="#008CD2" />
            <div>
              <strong style={{ fontSize: 15, color: '#0f172a' }}>
                ประวัติเวอร์ชัน (Version History)
              </strong>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                {docTitle} · ปัจจุบัน Rev {currentRevision}
              </div>
            </div>
          </div>
          <button type="button" className="context-prop-btn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: '12px 18px',
            background: '#f8fafc',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <label className="field-stack" style={{ flex: '1 1 240px', maxWidth: 320 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#475569' }}>
              ชื่อผู้แก้ไขปัจจุบัน (ใช้บันทึกในประวัติทุกครั้ง)
            </span>
            <input
              value={authorName}
              placeholder="เช่น สมชาย / Operator 1"
              onChange={(e) => onChangeAuthorName(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 11.5, color: '#64748b', lineHeight: 1.4, maxWidth: 230 }}>
              Undo/Redo เก็บทุกการแก้ไข · Version History เก็บเฉพาะจุดสำคัญ (Save / AI / Checkpoint) · สูงสุด 30 รายการ
            </div>
            {onCreateCheckpoint && (
              <button
                type="button"
                className="primary"
                style={{
                  minHeight: 30,
                  fontSize: 12,
                  padding: '0 10px',
                  gap: 5,
                  whiteSpace: 'nowrap',
                }}
                onClick={() => void onCreateCheckpoint()}
              >
                <Save size={13} />
                <span>บันทึกเวอร์ชันนี้</span>
              </button>
            )}
          </div>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'grid', gap: 10 }}>
          {versions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: 13 }}>
              ยังไม่มีประวัติเวอร์ชันสำหรับฉลากนี้ — ระบบจะบันทึกเมื่อกดบันทึกไฟล์ ใช้ AI หรือกด “บันทึกเวอร์ชันนี้”
            </div>
          ) : (
            versions.map((v, idx) => {
              const isLatest = idx === 0;
              return (
                <div
                  key={v.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: isLatest ? '1px solid #6EB43F' : '1px solid #e2e8f0',
                    background: isLatest ? '#f0fdf4' : '#ffffff',
                  }}
                >
                  <div style={{ display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: isLatest ? '#6EB43F' : '#e2e8f0',
                          color: isLatest ? '#ffffff' : '#334155',
                        }}
                      >
                        Rev {v.revision}
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: '#0f172a',
                        }}
                      >
                        {v.source === 'ai' ? (
                          <Sparkles size={13} color="#008CD2" />
                        ) : v.source === 'restore' ? (
                          <RotateCcw size={13} color="#6EB43F" />
                        ) : (
                          <User size={13} color="#475569" />
                        )}
                        <span>{v.author}</span>
                      </span>
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>
                        {new Date(v.timestamp).toLocaleString('th-TH')}
                      </span>
                      {isLatest && (
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#15803d' }}>
                          (เวอร์ชันล่าสุด)
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, color: '#334155' }}>{v.summary}</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      ขนาด {v.snapshot.width} × {v.snapshot.height} mm · {v.snapshot.objects.length} องค์ประกอบ
                    </div>
                  </div>
                  {!isLatest && (
                    <button
                      type="button"
                      onClick={() => onRestoreVersion(v)}
                      style={{ flexShrink: 0 }}
                    >
                      <RotateCcw size={13} />
                      <span>ย้อนกลับใช้เวอร์ชันนี้</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
