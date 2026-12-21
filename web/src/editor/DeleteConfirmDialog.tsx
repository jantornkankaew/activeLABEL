import React, { useEffect, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type { LabelObject } from '../types';

interface DeleteConfirmDialogProps {
  target: LabelObject;
  onConfirm: () => void;
  onCancel: () => void;
}

export const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  target,
  onConfirm,
  onCancel,
}) => {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(32, 33, 36, 0.35)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
      }}
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        style={{
          width: 380,
          maxWidth: '90vw',
          background: '#ffffff',
          borderRadius: 18,
          border: '1px solid #e5e4e1',
          padding: 24,
          boxShadow: '0 24px 60px rgba(32, 33, 36, 0.18)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: '#fef2f2',
              color: '#d32f2f',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Trash2 size={18} />
          </div>
          <div>
            <h3 id="delete-dialog-title" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
              ลบวัตถุออกจากฉลาก?
            </h3>
            <div style={{ fontSize: 12, color: '#777a80', marginTop: 2 }}>
              {target.name} ({target.kind})
            </div>
          </div>
        </div>

        <p style={{ margin: '0 0 20px', fontSize: 13, color: '#55595f', lineHeight: 1.55 }}>
          คุณต้องการลบ <strong>“{target.name}”</strong> ออกจากฉลากนี้ใช่หรือไม่? (สามารถกด Undo ย้อนกลับได้)
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            style={{ minHeight: 38, padding: '0 16px' }}
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onConfirm}
            style={{
              minHeight: 38,
              padding: '0 18px',
              background: '#d32f2f',
              borderColor: '#d32f2f',
              color: '#ffffff',
              fontWeight: 600,
            }}
          >
            ลบวัตถุ
          </button>
        </div>
      </div>
    </div>
  );
};
