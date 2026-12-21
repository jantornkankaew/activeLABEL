import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { BrandLogo } from '../editor/BrandLogo';
import { LabelSvgRenderer } from '../editor/LabelSvgRenderer';
import { INDUSTRY_TEMPLATES } from '../editor/industryTemplates';
import { AuthFormPanel } from './AuthFormPanel';
import type { StudioSession } from './studioAuth';
import './auth.css';

interface AuthPageProps {
  initialTab?: 'login' | 'register';
  preselectedPlan?: string;
  onBack: () => void;
  onAuthenticated: (session: StudioSession) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialTab = 'login',
  preselectedPlan,
  onBack,
  onAuthenticated,
}) => {
  const sampleTpl =
    INDUSTRY_TEMPLATES.find((t) => t.id === 'retail-50x25') ??
    INDUSTRY_TEMPLATES[0];

  return (
    <div className="sa-page">
      {/* Left Brand Showcase Panel */}
      <aside className="sa-showcase">
        <div className="sa-showcase-top">
          <div className="sa-brand-pill">
            <BrandLogo />
          </div>
          <button type="button" className="sa-back-btn" onClick={onBack}>
            <ArrowLeft size={14} /> กลับหน้าแรก
          </button>
        </div>

        <div className="sa-showcase-hero">
          <h1>ออกแบบฉลากได้ง่ายกว่าที่เคย ใช้ฟรี มี AI ช่วยทำ</h1>
          <p>
            สมัครใช้งานฟรีในไม่กี่วินาทีด้วย Google, Microsoft, LINE, Apple หรืออีเมล
            ครบทั้ง AI ช่วยออกแบบ รันเลขต่อเนื่อง พิมพ์จำนวนมาก และพร้อมขยายเป็นทีมได้ทันที
          </p>

          <div className="sa-trust-list">
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>ใช้ฟรีตลอดชีพ (สูงสุด 10 ฉลาก) ไม่ต้องใช้บัตรเครดิต</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>โยนรูปหรือพิมพ์บอกให้ AI ช่วยจัดวางฉลากให้อัตโนมัติ</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>รองรับ 2–4 ดวงต่อแถว รันเลขต่อเนื่อง และใช้งานออฟไลน์ได้</span>
            </div>
          </div>
        </div>

        <div className="sa-showcase-preview">
          <div className="sa-showcase-svg">
            <LabelSvgRenderer doc={sampleTpl.doc} widthPx={210} heightPx={105} />
          </div>
          <div style={{ minWidth: 160 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>{sampleTpl.doc.title}</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.85)', marginTop: 3 }}>
              {sampleTpl.doc.width} × {sampleTpl.doc.height} mm · {sampleTpl.doc.settings.dpi} DPI
            </div>
            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.75)', marginTop: 6 }}>
              ✓ พร้อมใช้งานและแชร์ต่อได้ทันที
            </div>
          </div>
        </div>

        <div className="sa-showcase-foot">
          © {new Date().getFullYear()} activeLABEL Enterprise Co., Ltd.
        </div>
      </aside>

      {/* Right Auth Form Card */}
      <main className="sa-page-right">
        <div className="sa-page-card">
          <button
            type="button"
            className="sa-btn-secondary sa-mobile-back"
            style={{ alignSelf: 'flex-start' }}
            onClick={onBack}
          >
            <ArrowLeft size={14} /> กลับหน้าแรก
          </button>

          <div>
            <h2 className="sa-title">
              {initialTab === 'register' ? 'สร้างบัญชี activeLABEL ฟรี' : 'ยินดีต้อนรับกลับมา'}
            </h2>
            <p className="sa-sub">
              เลือกเข้าสู่ระบบด้วยบัญชีโซเชียล หรือใช้อีเมลของคุณด้านล่าง
            </p>
          </div>

          <AuthFormPanel
            initialTab={initialTab}
            preselectedPlan={preselectedPlan}
            onAuthenticated={onAuthenticated}
          />
        </div>
      </main>
    </div>
  );
};
