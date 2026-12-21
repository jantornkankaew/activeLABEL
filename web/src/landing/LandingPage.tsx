import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  Building2,
  Check,
  Cpu,
  Layers,
  Radio,
  Ruler,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  FALLBACK_PLANS,
  FEATURE_LABELS,
  fetchStudioPlans,
  type StudioFeatureKey,
  type StudioPlan,
} from '../auth/studioAuth';
import { BrandLogo } from '../editor/BrandLogo';
import { LabelSvgRenderer } from '../editor/LabelSvgRenderer';
import { INDUSTRY_TEMPLATES } from '../editor/industryTemplates';
import './landing.css';

interface LandingPageProps {
  onOpenAuth: (tab: 'login' | 'register', planCode?: string) => void;
  onContinueLocal: () => void;
  onQuickDemoLogin: () => Promise<void>;
}

const FEATURE_ORDER: StudioFeatureKey[] = [
  'multiAcross',
  'serialization',
  'batchPrint',
  'aiDesigner',
  'rfidEncode',
  'companyTemplates',
];

const PREVIEW_TEMPLATES: Array<{ id: string; label: string }> = [
  { id: 'retail-50x25', label: 'Retail 50×25' },
  { id: 'ship-100x150', label: 'Waybill 100×150' },
  { id: 'food-60x40', label: 'Food & อย. 60×40' },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenAuth,
  onContinueLocal,
  onQuickDemoLogin,
}) => {
  const [plans, setPlans] = useState<StudioPlan[]>(FALLBACK_PLANS);
  const [activePreviewId, setActivePreviewId] = useState<string>('retail-50x25');
  const [renderMode, setRenderMode] = useState<'vector' | 'thermal1bit'>('vector');
  const [previewDpi, setPreviewDpi] = useState<203 | 300>(203);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  useEffect(() => {
    fetchStudioPlans().then(setPlans).catch(() => {});
  }, []);

  const previewTemplate = useMemo(
    () =>
      INDUSTRY_TEMPLATES.find((t) => t.id === activePreviewId) ??
      INDUSTRY_TEMPLATES[0],
    [activePreviewId],
  );

  const previewSpecs = useMemo(() => {
    const wMm = Math.max(1, previewTemplate.doc.width);
    const hMm = Math.max(1, previewTemplate.doc.height);
    const scale = Math.min(460 / wMm, 235 / hMm);
    const widthPx = Math.round(wMm * scale);
    const heightPx = Math.round(hMm * scale);
    const widthDots = Math.round((wMm * previewDpi) / 25.4);
    const heightDots = Math.round((hMm * previewDpi) / 25.4);
    const dotPitchMm = (25.4 / previewDpi).toFixed(3);
    const rawBytes = Math.ceil(widthDots / 8) * heightDots;
    const estZ64Bytes = Math.max(240, Math.round(rawBytes * 0.045));
    return { widthPx, heightPx, widthDots, heightDots, dotPitchMm, estZ64Bytes, wMm, hMm };
  }, [previewTemplate, previewDpi]);

  const handleDemo = async () => {
    setDemoError(null);
    setDemoBusy(true);
    try {
      await onQuickDemoLogin();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบ Demo ได้');
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="lp-root">
      {/* Frosted Dark Glass Sticky Navbar */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#top" className="lp-dark-brand" style={{ textDecoration: 'none' }}>
            <BrandLogo compact />
          </a>

          <nav className="lp-nav-links" aria-label="Landing Navigation">
            <a href="#stage">Printhead Stage</a>
            <a href="#architecture">สถาปัตยกรรม</a>
            <a href="#pricing">แพ็กเกจราคา</a>
            <a href="#enterprise">สำหรับองค์กร</a>
          </nav>

          <div className="lp-nav-cta">
            <button
              type="button"
              className="lp-nav-login"
              onClick={() => onOpenAuth('login')}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              className="lp-pill lp-pill-primary"
              onClick={() => onOpenAuth('register', 'FREE')}
            >
              เริ่มใช้งานฟรี
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Obsidian Precision Hero + Interactive Printhead Stage */}
        <section className="lp-hero-band">
          <div className="lp-hero-inner">
            <div className="lp-eyebrow">
              <span className="lp-live-dot" />
              <span>Universal Auto-ID · 1-Bit Thermal Precision</span>
            </div>

            <h1 className="lp-hero-title">
              ความแม่นยำระดับหัวพิมพ์<br />
              <span className="lp-grad">ออกแบบฉลากให้คมชัดทุกจุด</span>
            </h1>

            <p className="lp-hero-sub">
              <strong>activeLABEL Studio</strong> แพลตฟอร์มออกแบบฉลากบาร์โค้ดขนาดมิลลิเมตรจริง
              จำลองภาพ 1-Bit ตามหัวพิมพ์ 203 / 300 DPI ส่งออกขนาดเล็กที่สุดด้วย Z64
              และสั่งพิมพ์ต่อเนื่องได้แม้ไม่มีอินเทอร์เน็ต
            </p>

            <div className="lp-hero-actions">
              <button
                type="button"
                className="lp-pill lp-pill-primary lp-pill-lg"
                onClick={() => onOpenAuth('register', 'FREE')}
              >
                <span>เริ่มต้นใช้งานฟรี</span>
                <ArrowRight size={17} />
              </button>
              <button
                type="button"
                className="lp-pill lp-pill-dark lp-pill-lg"
                onClick={onContinueLocal}
              >
                ทดลองใช้งานทันที
              </button>
            </div>

            <div className="lp-hero-submeta">
              <span>✓ ฟรี 10 ฉลาก ไม่ต้องใช้บัตรเครดิต</span>
              <span>✓ เชื่อมต่อ Google · Microsoft · LINE · Apple</span>
              <button
                type="button"
                className="lp-demo-link"
                disabled={demoBusy}
                onClick={() => void handleDemo()}
              >
                {demoBusy ? 'กำลังเข้าสู่ระบบ Demo...' : 'เข้าสู่ระบบด้วยบัญชี Demo →'}
              </button>
            </div>
            {demoError && (
              <div style={{ color: '#fca5a5', fontSize: 12.5, marginTop: 10 }}>{demoError}</div>
            )}
          </div>

          {/* Interactive Printhead Precision Stage */}
          <div id="stage" className="lp-stage-shell" aria-label="Interactive Printhead Precision Stage">
            <div className="lp-stage-bar">
              <div className="lp-stage-dots" aria-hidden="true">
                <span className="lp-win-dot" />
                <span className="lp-win-dot" />
                <span className="lp-win-dot" />
                <span
                  style={{
                    marginLeft: 8,
                    fontFamily: 'ui-monospace, SF Mono, Menlo, monospace',
                    fontSize: 11.5,
                    color: 'rgba(148,163,184,0.85)',
                  }}
                >
                  LIVE PRINTHEAD PREVIEW
                </span>
              </div>

              <div className="lp-stage-controls">
                <div className="lp-seg-group" role="tablist" aria-label="Template Selector">
                  {PREVIEW_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={activePreviewId === t.id}
                      className={`lp-seg-pill ${activePreviewId === t.id ? 'active' : ''}`}
                      onClick={() => setActivePreviewId(t.id)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="lp-seg-group" role="tablist" aria-label="Render Mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={renderMode === 'vector'}
                    className={`lp-seg-pill ${renderMode === 'vector' ? 'active' : ''}`}
                    onClick={() => setRenderMode('vector')}
                  >
                    Vector mm
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={renderMode === 'thermal1bit'}
                    className={`lp-seg-pill ${renderMode === 'thermal1bit' ? 'active' : ''}`}
                    onClick={() => setRenderMode('thermal1bit')}
                  >
                    1-Bit Thermal
                  </button>
                </div>

                <div className="lp-seg-group" role="tablist" aria-label="Resolution DPI">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewDpi === 203}
                    className={`lp-seg-pill ${previewDpi === 203 ? 'active' : ''}`}
                    onClick={() => setPreviewDpi(203)}
                  >
                    203 DPI
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewDpi === 300}
                    className={`lp-seg-pill ${previewDpi === 300 ? 'active' : ''}`}
                    onClick={() => setPreviewDpi(300)}
                  >
                    300 DPI
                  </button>
                </div>
              </div>
            </div>

            <div className="lp-stage-canvas">
              <div className="lp-ruler-wrap" style={{ width: previewSpecs.widthPx }}>
                <div className="lp-ruler-top">
                  <span>0 mm</span>
                  <span>{(previewSpecs.wMm / 2).toFixed(0)} mm</span>
                  <span>{previewSpecs.wMm} mm</span>
                </div>
                <div className={`lp-label-mount ${renderMode === 'thermal1bit' ? 'is-1bit' : ''}`}>
                  <LabelSvgRenderer
                    doc={previewTemplate.doc}
                    widthPx={previewSpecs.widthPx}
                    heightPx={previewSpecs.heightPx}
                  />
                </div>
              </div>
            </div>

            <div className="lp-stage-telemetry">
              <div className="lp-telem-group">
                <span className="lp-telem-item">
                  HEAD <strong>{previewDpi} DPI</strong>
                </span>
                <span className="lp-telem-item">
                  PITCH <strong>{previewSpecs.dotPitchMm} mm/dot</strong>
                </span>
                <span className="lp-telem-item">
                  RASTER <strong>{previewSpecs.widthDots} × {previewSpecs.heightDots} dots</strong>
                </span>
                <span className="lp-telem-item">
                  Z64 EST. <strong>~{previewSpecs.estZ64Bytes.toLocaleString()} B</strong>
                </span>
              </div>
              <span className="lp-pass-chip">
                <ShieldCheck size={13} />
                {renderMode === 'thermal1bit' ? '1-Bit Printhead Exact' : 'ISO/IEC Readable'}
              </span>
            </div>
          </div>
        </section>

        {/* Tesla Engineering Metrics Strip */}
        <section className="lp-metrics-band" aria-label="Technical Specifications">
          <div className="lp-metrics-grid">
            <div className="lp-metric">
              <div className="lp-metric-val">0.085 mm</div>
              <div className="lp-metric-lbl">ความละเอียดหัวพิมพ์ระดับจุด (300 DPI)</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">1-Bit</div>
              <div className="lp-metric-lbl">ZPL Z64 / TSPL Binary ไม่สูญเสียความคม</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">2–4×</div>
              <div className="lp-metric-lbl">จัดวางดวงฉลากต่อแถวอัตโนมัติ</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">100%</div>
              <div className="lp-metric-lbl">พิมพ์งานต่อเนื่องได้แม้ไม่มีอินเทอร์เน็ต</div>
            </div>
          </div>
        </section>

        {/* Apple Porcelain Bento Grid */}
        <section id="architecture" className="lp-bento-band">
          <div className="lp-section-head">
            <div className="lp-kicker">Precision Architecture</div>
            <h2>เรียบง่ายภายนอก วิศวกรรมระดับอุตสาหกรรมภายใน</h2>
            <p>
              ออกแบบครั้งเดียว ได้ทั้งความเที่ยงตรงบนหน้าจอและการพิมพ์จริงที่เครื่องอ่านบาร์โค้ดสแกนติดทุกดวง
            </p>
          </div>

          <div className="lp-bento-grid">
            {/* Large Obsidian Bento */}
            <article className="lp-bento span-7 obsidian">
              <div className="lp-bento-ico dark">
                <Ruler size={21} />
              </div>
              <h3>Physical mm &amp; Multi-Across Roll Engine</h3>
              <p>
                แยก Paper Size ออกจาก Label Size อย่างถูกต้อง กำหนดขอบซ้าย-ขวา-บน-ล่างและ Gap
                ระหว่างดวง พร้อมคำนวณจำนวน 2, 3, 4 ดวงต่อแถวให้ตรงกับม้วนจริง
              </p>
              <div className="lp-across-demo" aria-hidden="true">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="lp-mini-tag">
                    <span>SKU-1004{n}</span>
                    <div className="lp-mini-bars" />
                    <span style={{ color: '#64748b' }}>40 × 22 mm</span>
                  </div>
                ))}
              </div>
            </article>

            {/* Verifier Bento */}
            <article className="lp-bento span-5 pure">
              <div className="lp-bento-ico green">
                <Barcode size={21} />
              </div>
              <h3>1-Bit Barcode Verifier</h3>
              <p>
                คำนวณ X-dimension, mil และ integer dots/module พร้อมทดสอบถอดรหัสบาร์โค้ดและ QR
                จากภาพ 1-Bit จริงก่อนส่งพิมพ์
              </p>
              <div className="lp-spec-chips">
                <div className="lp-spec-box">
                  <small>X-DIM @ 203 DPI</small>
                  <b>0.375 mm · 14.8 mil</b>
                </div>
                <div className="lp-spec-box">
                  <small>MODULE SNAP</small>
                  <b>3 dots/mod (Crisp)</b>
                </div>
              </div>
            </article>

            <article className="lp-bento span-4 ice">
              <div className="lp-bento-ico green">
                <Sparkles size={21} />
              </div>
              <h3>AI Image-to-Label</h3>
              <p>
                ลากรูปตัวอย่างฉลากหรือพิมพ์คำสั่งภาษาไทย เพื่อให้ AI ถอด Layout ฟอนต์และบาร์โค้ดให้อัตโนมัติ
              </p>
            </article>

            <article className="lp-bento span-4 ice">
              <div className="lp-bento-ico">
                <Cpu size={21} />
              </div>
              <h3>Serialization &amp; Batch</h3>
              <p>
                รันเลขต่อเนื่องพร้อมจำค่าล่าสุดไว้พิมพ์ต่อรอบหน้า และรองรับ Batch CSV/Excel ในแพ็กเกจ Pro
              </p>
            </article>

            <article className="lp-bento span-4 pure">
              <div className="lp-bento-ico">
                <Radio size={21} />
              </div>
              <h3>RAIN UHF RFID &amp; GS1</h3>
              <p>
                โครงสร้าง SGTIN-96 / SSCC-96 พร้อมฐานข้อมูลกันเลข EPC ซ้ำ แยกตรวจ Encode กับงานพิมพ์ชัดเจน
              </p>
            </article>

            {/* Full-width Team & ERP Banner Bento */}
            <article id="enterprise" className="lp-bento span-12 sky">
              <div style={{ maxWidth: 660 }}>
                <div className="lp-bento-ico" style={{ marginBottom: 10 }}>
                  <Users size={21} />
                </div>
                <h3>เริ่มใช้งานเดี่ยววันนี้ ขยายสู่ Team &amp; Autonomous ERP ได้ทันที</h3>
                <p style={{ marginTop: 6 }}>
                  ทุกบัญชีเชื่อมต่อฐานข้อมูลกลางรองรับ Company Template Library สำหรับองค์กรหลายสาขา
                  การคุมแพ็กเกจ/โควตาโดยแอดมิน และการสั่งซื้อม้วนสติกเกอร์อัตโนมัติตามยอดพิมพ์จริง
                </p>
              </div>
              <button
                type="button"
                className="lp-pill lp-pill-primary lp-pill-lg"
                onClick={() => onOpenAuth('register', 'TEAM')}
              >
                <Building2 size={16} />
                <span>เริ่มต้นสำหรับองค์กร</span>
              </button>
            </article>
          </div>
        </section>

        {/* Minimal 3-Step Workflow */}
        <section className="lp-steps-band">
          <div className="lp-steps-grid">
            <div className="lp-step">
              <span className="lp-step-num">01 · DESIGN</span>
              <h3>ออกแบบขนาด mm จริง</h3>
              <p>เลือกจากแม่แบบ 15+ อุตสาหกรรม หรือให้ AI ช่วยวางองค์ประกอบบน Canvas ขนาดจริง</p>
            </div>
            <div className="lp-step">
              <span className="lp-step-num">02 · VERIFY</span>
              <h3>ตรวจสอบคุณภาพ 1-Bit</h3>
              <p>พรีวิวตามความละเอียดหัวพิมพ์ 203/300 DPI เพื่อความมั่นใจว่าสแกนติดตั้งแต่ดวงแรก</p>
            </div>
            <div className="lp-step">
              <span className="lp-step-num">03 · PRINT &amp; SCALE</span>
              <h3>พิมพ์เร็ว ไม่พึ่งคลาวด์</h3>
              <p>ส่งพิมพ์แบบบีบอัด Z64/TSPL Binary พร้อมซิงก์เทมเพลตและขยายสู่ทีมในอนาคต</p>
            </div>
          </div>
        </section>

        {/* Luxury Live Dynamic Pricing */}
        <section id="pricing" className="lp-pricing-band">
          <div className="lp-section-head">
            <div className="lp-kicker">Packages</div>
            <h2>เลือกแพ็กเกจที่ตรงกับขนาดงานของคุณ</h2>
            <p>
              ราคาและโควตาซิงก์สดจากศูนย์กลางของ activeLABEL เริ่มต้นฟรีได้ทันทีโดยไม่ต้องใช้บัตรเครดิต
            </p>
          </div>

          <div className="lp-price-grid">
            {plans.map((p) => {
              const isFlagship = p.code === 'PRO';
              return (
                <div key={p.code} className={`lp-price-card ${isFlagship ? 'flagship' : ''}`}>
                  <div className="lp-price-head">
                    <h3>{p.name}</h3>
                    {isFlagship && <span className="lp-tag green">แนะนำ</span>}
                    {p.code === 'TEAM' && (
                      <span className="lp-tag blue">
                        <Layers size={12} /> องค์กร
                      </span>
                    )}
                  </div>
                  <div className="lp-price-amt">
                    {p.priceThb > 0 ? `฿${p.priceThb.toLocaleString()}` : '฿0'}
                    <span> / เดือน</span>
                  </div>
                  <p className="lp-price-desc">{p.description}</p>
                  <div className="lp-price-quota">
                    {p.maxLabels === -1
                      ? 'บันทึกฉลากไม่จำกัด'
                      : `บันทึกได้สูงสุด ${p.maxLabels} ฉลาก`}{' '}
                    · {p.maxUsers} ผู้ใช้งาน
                  </div>
                  <ul className="lp-price-list">
                    {FEATURE_ORDER.map((k) => {
                      const on = Boolean(p.features?.[k]);
                      return (
                        <li key={k} className={on ? '' : 'off'}>
                          {on ? (
                            <Check size={15} color={isFlagship ? '#84cc50' : '#6EB43F'} />
                          ) : (
                            <X size={14} color={isFlagship ? 'rgba(148,163,184,0.4)' : '#cbd5e1'} />
                          )}
                          <span>{FEATURE_LABELS[k]}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    className={`lp-pill lp-pill-lg ${
                      isFlagship
                        ? 'lp-pill-green'
                        : p.code === 'FREE'
                          ? 'lp-pill-primary'
                          : 'lp-pill-light'
                    }`}
                    style={{ width: '100%', marginTop: 6 }}
                    onClick={() => onOpenAuth('register', p.code)}
                  >
                    {p.code === 'FREE' ? 'สมัครใช้งานฟรี' : `เริ่มต้นด้วย ${p.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Obsidian Closing CTA */}
        <section className="lp-closing-band">
          <h2>ออกแบบและพิมพ์ฉลากยุคใหม่ เริ่มต้นได้วันนี้</h2>
          <p>
            สร้างบัญชีฟรีในไม่กี่วินาทีด้วย Google, Microsoft, LINE, Apple หรืออีเมลบริษัท
            พร้อมใช้งานจริงทั้งบนเว็บและเครื่องพิมพ์บาร์โค้ดของคุณ
          </p>
          <div className="lp-hero-actions" style={{ marginTop: 32 }}>
            <button
              type="button"
              className="lp-pill lp-pill-primary lp-pill-lg"
              onClick={() => onOpenAuth('register', 'FREE')}
            >
              <span>สร้างบัญชีฟรี</span>
              <ArrowRight size={17} />
            </button>
            <button
              type="button"
              className="lp-pill lp-pill-dark lp-pill-lg"
              onClick={() => onOpenAuth('login')}
            >
              เข้าสู่ระบบ
            </button>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-dark-brand">
            <BrandLogo compact />
          </div>
          <div>© {new Date().getFullYear()} activeLABEL Enterprise Co., Ltd. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};
