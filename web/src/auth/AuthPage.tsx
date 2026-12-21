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
          <h1>เริ่มออกแบบและพิมพ์ฉลากคมชัด 1-Bit ได้ในไม่กี่วินาที</h1>
          <p>
            เชื่อมต่อบัญชีเดียวใช้ได้ทั้ง Google, Microsoft, LINE, Apple หรืออีเมลบริษัท
            ซิงก์ฉลากของคุณและพร้อมขยายเป็นทีมเมื่อธุรกิจเติบโต
          </p>

          <div className="sa-trust-list">
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>เริ่มฟรี 10 ฉลากทันที ไม่ต้องใช้บัตรเครดิต</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>บาร์โค้ดคมชัด 203 / 300 DPI พร้อม 2–4 ดวงต่อแถว</span>
            </div>
            <div className="sa-trust-item">
              <span className="sa-trust-ico"><Check size={13} /></span>
              <span>พิมพ์งานต่อเนื่องได้แม้ไม่มีอินเทอร์เน็ต</span>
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
              ✓ 1-Bit Thermal Verified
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
