import React from 'react';
import { X } from 'lucide-react';
import { BrandLogo } from '../editor/BrandLogo';
import { AuthFormPanel } from './AuthFormPanel';
import type { StudioSession } from './studioAuth';
import './auth.css';

interface AuthModalProps {
  canDismiss?: boolean;
  initialTab?: 'login' | 'register';
  preselectedPlan?: string;
  onAuthenticated: (session: StudioSession) => void;
  onClose?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  canDismiss = false,
  initialTab = 'login',
  preselectedPlan,
  onAuthenticated,
  onClose,
}) => {
  return (
    <div
      className="sa-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="activeLABEL Studio Sign In"
      onClick={(e) => {
        if (canDismiss && onClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sa-modal">
        <div className="sa-head">
          <div>
            <BrandLogo />
            <h2 className="sa-title" style={{ marginTop: 10 }}>
              {initialTab === 'register' ? 'สมัครใช้งานฟรี' : 'เข้าสู่ระบบ activeLABEL'}
            </h2>
            <p className="sa-sub">
              เชื่อมต่อด้วย Google, Microsoft, LINE, Apple หรืออีเมลของคุณ
            </p>
          </div>
          {canDismiss && onClose && (
            <button type="button" className="sa-close" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          )}
        </div>

        <AuthFormPanel
          initialTab={initialTab}
          preselectedPlan={preselectedPlan}
          onAuthenticated={onAuthenticated}
        />
      </div>
    </div>
  );
};
