import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { BrandLogo } from '../editor/BrandLogo';
import { LabelSvgRenderer } from '../editor/LabelSvgRenderer';
import { SHOWCASE_LABELS } from '../landing/showcaseLabels';
import { AuthFormPanel } from './AuthFormPanel';
import type { StudioSession } from './studioAuth';
import './auth.css';

interface AuthPageProps {
  initialTab?: 'login' | 'register';
  preselectedPlan?: string;
  sessionNotice?: string | null;
  onBack: () => void;
  onAuthenticated: (session: StudioSession) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialTab = 'login',
  preselectedPlan,
  sessionNotice = null,
  onBack,
  onAuthenticated,
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'register'>(initialTab);
  const sampleTpl = SHOWCASE_LABELS[0];

  return (
    <div className="sa-page">
      {/* Left Obsidian Showcase Panel */}
      <aside className="sa-showcase">
        <div>
          <button
            type="button"
            className="sa-brand-btn sa-dark-brand"
            onClick={onBack}
            title="กลับหน้าแรก activeLABEL"
            aria-label="activeLABEL home"
          >
            <BrandLogo />
          </button>
        </div>

        <div className="sa-showcase-hero">
          <div className="sa-showcase-eyebrow">
            <span className="sa-live-dot" />
            <span>Free Plan · AI Label Studio</span>
          </div>

          <h1>
            ออกแบบฉลากด้วย AI<br />
            <span className="sa-grad">เริ่มใช้ฟรีได้ทันที</span>
          </h1>
          <p>
            สมัครง่ายในไม่กี่วินาทีด้วย Google, Microsoft, LINE, Apple หรืออีเมล
            ครบทั้งแม่แบบ 15+ อุตสาหกรรม รันเลขต่อเนื่อง และพร้อมขยายเป็นทีมได้ทันที
          </p>

          <div className="sa-trust-list">
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={12} /></span>
              <span>ใช้ฟรีตลอดชีพ (สูงสุด 10 ฉลาก) ไม่ต้องใช้บัตรเครดิต</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={12} /></span>
              <span>โยนรูปหรือพิมพ์บอกให้ AI ช่วยจัดวางฉลากให้อัตโนมัติ</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={12} /></span>
              <span>รองรับ 2–4 ดวงต่อแถว รันเลขต่อเนื่อง และใช้งานออฟไลน์ได้</span>
            </div>
          </div>
        </div>

        <div className="sa-showcase-preview">
          <div className="sa-showcase-svg">
            <LabelSvgRenderer doc={sampleTpl.doc} widthPx={228} heightPx={133} />
          </div>
          <div style={{ minWidth: 160 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{sampleTpl.doc.title}</div>
            <div style={{ fontSize: 12, color: 'rgba(203,213,225,0.85)', marginTop: 4 }}>
              {sampleTpl.doc.width} × {sampleTpl.doc.height} mm · EAN-13
            </div>
            <div style={{ fontSize: 11.5, color: '#a3e635', fontWeight: 600, marginTop: 8 }}>
              ✓ พร้อมใช้งานและแชร์ต่อได้ทันที
            </div>
          </div>
        </div>

        <div className="sa-showcase-foot">
          © {new Date().getFullYear()} activeLABEL Enterprise Co., Ltd.
        </div>
      </aside>

      {/* Right Porcelain Auth Card */}
      <main className="sa-page-right">
        <div className="sa-page-card">
          <div className="sa-mobile-brand">
            <button
              type="button"
              className="sa-brand-btn"
              onClick={onBack}
              title="กลับหน้าแรก activeLABEL"
              aria-label="activeLABEL home"
            >
              <BrandLogo />
            </button>
          </div>

          <div className="sa-card-head">
            <h2 className="sa-title">
              {activeTab === 'register' ? 'สร้างบัญชี activeLABEL ฟรี' : 'ยินดีต้อนรับกลับมา'}
            </h2>
            <p className="sa-sub">
              {activeTab === 'register'
                ? 'เลือกวิธีสมัครด้วยโซเชียลหรืออีเมลของคุณ'
                : 'เข้าสู่ระบบด้วยบัญชีโซเชียลหรืออีเมลของคุณ'}
            </p>
          </div>

          <AuthFormPanel
            initialTab={initialTab}
            preselectedPlan={preselectedPlan}
            sessionNotice={sessionNotice}
            onTabChange={setActiveTab}
            onAuthenticated={onAuthenticated}
          />
        </div>
      </main>
    </div>
  );
};
