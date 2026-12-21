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
import { SHOWCASE_LABELS } from './showcaseLabels';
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

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenAuth,
  onContinueLocal,
  onQuickDemoLogin,
}) => {
  const [plans, setPlans] = useState<StudioPlan[]>(FALLBACK_PLANS);
  const [activePreviewId, setActivePreviewId] = useState<string>(SHOWCASE_LABELS[0].id);
  const [renderMode, setRenderMode] = useState<'vector' | 'thermal1bit'>('vector');
  const [previewDpi, setPreviewDpi] = useState<203 | 300>(203);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  useEffect(() => {
    fetchStudioPlans().then(setPlans).catch(() => {});
  }, []);

  const previewTemplate = useMemo(
    () =>
      SHOWCASE_LABELS.find((t) => t.id === activePreviewId) ??
      SHOWCASE_LABELS[0],
    [activePreviewId],
  );

  const previewSpecs = useMemo(() => {
    const wMm = Math.max(1, previewTemplate.doc.width);
    const hMm = Math.max(1, previewTemplate.doc.height);
    const scale = Math.min(480 / wMm, 290 / hMm);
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
            <a href="#stage">ทดลองตัวอย่าง</a>
            <a href="#architecture">ความสามารถ</a>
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
              <span>เริ่มต้นใช้งานฟรี · ออกแบบฉลากด้วย AI ในไม่กี่วินาที</span>
            </div>

            <h1 className="lp-hero-title">
              ออกแบบฉลากระดับมืออาชีพ<br />
              <span className="lp-grad">ใช้ง่าย ใช้ฟรี มี AI ช่วยทำ</span>
            </h1>

            <p className="lp-hero-sub">
              <strong>activeLABEL Studio</strong> แพลตฟอร์มออกแบบและพิมพ์ฉลากบาร์โค้ดยุคใหม่
              แค่พิมพ์บอกหรือโยนรูปตัวอย่างให้ AI ช่วยจัดวางให้ทันที รองรับรันเลขต่อเนื่อง
              2–4 ดวงต่อแถว พิมพ์จำนวนมาก และใช้งานฟรีได้ทันทีโดยไม่ต้องลงโปรแกรม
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
                ลองออกแบบทันที
              </button>
            </div>

            <div className="lp-hero-submeta">
              <span>✓ ใช้ฟรีตลอดชีพ (สูงสุด 10 ฉลาก) ไม่ต้องผูกบัตร</span>
              <span>✓ สมัครง่ายด้วย Google · Microsoft · LINE · Apple</span>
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
                  LIVE STUDIO PREVIEW
                </span>
              </div>

              <div className="lp-stage-controls">
                <div className="lp-seg-group" role="tablist" aria-label="Template Selector">
                  {SHOWCASE_LABELS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={activePreviewId === t.id}
                      className={`lp-seg-pill ${activePreviewId === t.id ? 'active' : ''}`}
                      onClick={() => setActivePreviewId(t.id)}
                    >
                      {t.tabLabel}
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
                {renderMode === 'thermal1bit' ? 'พรีวิวก่อนพิมพ์จริง' : 'พร้อมใช้งานและสั่งพิมพ์ทันที'}
              </span>
            </div>
          </div>
        </section>

        {/* Key Highlights Strip */}
        <section className="lp-metrics-band" aria-label="Platform Highlights">
          <div className="lp-metrics-grid">
            <div className="lp-metric">
              <div className="lp-metric-val">฿0</div>
              <div className="lp-metric-lbl">เริ่มต้นใช้งานฟรี ไม่มีวันหมดอายุ</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">AI</div>
              <div className="lp-metric-lbl">โยนรูปหรือพิมพ์บอก สร้างฉลากให้อัตโนมัติ</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">15+</div>
              <div className="lp-metric-lbl">แม่แบบสำเร็จรูป ครอบคลุมทุกอุตสาหกรรม</div>
            </div>
            <div className="lp-metric">
              <div className="lp-metric-val">3 คลิก</div>
              <div className="lp-metric-lbl">ออกแบบ รันเลขต่อเนื่อง และสั่งพิมพ์ทันที</div>
            </div>
          </div>
        </section>

        {/* Apple Porcelain Bento Grid */}
        <section id="architecture" className="lp-bento-band">
          <div className="lp-section-head">
            <div className="lp-kicker">Capabilities &amp; AI</div>
            <h2>ครบทุกความสามารถ ใช้ง่ายกว่าที่เคย มี AI เป็นผู้ช่วย</h2>
            <p>
              ไม่ว่าคุณจะเป็นร้านค้าออนไลน์ โรงงาน หรือคลังสินค้า
              ก็ออกแบบและพิมพ์ฉลากได้จบในที่เดียว โดยไม่ต้องมีพื้นฐานกราฟิก
            </p>
          </div>

          <div className="lp-bento-grid">
            {/* Large Obsidian AI Bento */}
            <article className="lp-bento span-7 obsidian">
              <div className="lp-bento-ico dark">
                <Sparkles size={21} />
              </div>
              <h3>AI ออกแบบฉลากจากคำสั่งและรูปภาพ</h3>
              <p>
                แค่พิมพ์บอกว่าต้องการฉลากแบบไหน หรืออัปโหลดรูปฉลากเดิม
                AI จะถอดโครงสร้าง ข้อความ และบาร์โค้ดให้พร้อมแก้ไขและพิมพ์ได้ทันที
              </p>
              <div className="lp-across-demo" aria-hidden="true">
                {SHOWCASE_LABELS.map((item) => {
                  const s = Math.min(160 / item.doc.width, 92 / item.doc.height);
                  const wPx = Math.round(item.doc.width * s);
                  const hPx = Math.round(item.doc.height * s);
                  return (
                    <div key={item.id} className="lp-mini-tag">
                      <div className="lp-mini-svg-stage">
                        <div className="lp-mini-svg-frame" style={{ width: wPx, height: hPx }}>
                          <LabelSvgRenderer doc={item.doc} widthPx={wPx} heightPx={hPx} />
                        </div>
                      </div>
                      <div className="lp-mini-caption">
                        <span>{item.shortTitle}</span>
                        <span style={{ color: '#64748b' }}>
                          {item.doc.width}×{item.doc.height}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            {/* Free & Easy Bento */}
            <article className="lp-bento span-5 pure">
              <div className="lp-bento-ico green">
                <Barcode size={21} />
              </div>
              <h3>ใช้ฟรี ใช้ง่าย เปิดเว็บเริ่มทำได้ทันที</h3>
              <p>
                ไม่ต้องติดตั้งโปรแกรมให้ยุ่งยาก สมัครฟรีในไม่กี่วินาทีด้วย
                Google, LINE, Microsoft หรือ Apple พร้อมแม่แบบพร้อมใช้กว่า 15 อุตสาหกรรม
              </p>
              <div className="lp-spec-chips">
                <div className="lp-spec-box">
                  <small>FREE PLAN</small>
                  <b>฿0 / ตลอดชีพ (10 ฉลาก)</b>
                </div>
                <div className="lp-spec-box">
                  <small>QUICK START</small>
                  <b>เปิดเว็บใช้งานได้ทันที</b>
                </div>
              </div>
            </article>

            <article className="lp-bento span-4 ice">
              <div className="lp-bento-ico green">
                <Ruler size={21} />
              </div>
              <h3>จัดวาง 2–4 ดวงต่อแถวอัตโนมัติ</h3>
              <p>
                ตั้งค่าขนาดกระดาษ ขนาดดวง ขอบ และช่องว่างได้อิสระ
                พรีวิวเห็นหน้าตาจริงก่อนพิมพ์ทุกครั้ง
              </p>
            </article>

            <article className="lp-bento span-4 ice">
              <div className="lp-bento-ico">
                <Cpu size={21} />
              </div>
              <h3>รันเลขต่อเนื่อง &amp; พิมพ์จากไฟล์ข้อมูล</h3>
              <p>
                สร้างเลข Serial อัตโนมัติพร้อมจำเลขล่าสุด
                และนำเข้าข้อมูลจำนวนมากจาก CSV/Excel ได้ในไม่กี่คลิก
              </p>
            </article>

            <article className="lp-bento span-4 pure">
              <div className="lp-bento-ico">
                <Radio size={21} />
              </div>
              <h3>ครบทั้ง Barcode, QR &amp; RFID</h3>
              <p>
                รองรับบาร์โค้ดและ QR มาตรฐานสากล รวมถึง RAIN UHF RFID
                (SGTIN-96 / SSCC-96) พร้อมตรวจสอบก่อนพิมพ์
              </p>
            </article>

            {/* Full-width Team & ERP Banner Bento */}
            <article id="enterprise" className="lp-bento span-12 sky">
              <div style={{ maxWidth: 660 }}>
                <div className="lp-bento-ico" style={{ marginBottom: 10 }}>
                  <Users size={21} />
                </div>
                <h3>เริ่มฟรีแบบเดี่ยววันนี้ ขยายสู่ทีมและระบบ ERP อัตโนมัติได้ทันที</h3>
                <p style={{ marginTop: 6 }}>
                  แชร์เทมเพลตให้พนักงานทั้งบริษัท คุมสิทธิ์แพ็กเกจจากศูนย์กลาง
                  และสั่งเติมสต็อกสติกเกอร์ได้ในระบบเดียว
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
              <span className="lp-step-num">01 · ASK AI OR TEMPLATE</span>
              <h3>เลือกแม่แบบ หรือให้ AI ช่วยสร้าง</h3>
              <p>โยนรูปฉลากเดิม พิมพ์คำสั่งภาษาไทย หรือเลือกจากแม่แบบ 15+ อุตสาหกรรม</p>
            </div>
            <div className="lp-step">
              <span className="lp-step-num">02 · EDIT EASILY</span>
              <h3>ปรับแก้และใส่ข้อมูลได้ง่าย</h3>
              <p>ลากวางข้อความ บาร์โค้ด QR รันเลขต่อเนื่อง และตั้งค่าจำนวนดวงต่อแถวได้ในไม่กี่คลิก</p>
            </div>
            <div className="lp-step">
              <span className="lp-step-num">03 · PRINT FREE</span>
              <h3>สั่งพิมพ์และบันทึกไว้ใช้ซ้ำได้ฟรี</h3>
              <p>พิมพ์ตรงเข้าเครื่องพิมพ์บาร์โค้ด บันทึกไฟล์ไว้เรียกใช้ซ้ำ และแชร์ต่อให้ทีมได้เมื่อธุรกิจโต</p>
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
          <h2>เริ่มออกแบบฉลากด้วย AI ฟรีได้เลยวันนี้</h2>
          <p>
            สมัครใช้งานฟรีในไม่กี่วินาทีด้วย Google, LINE, Microsoft, Apple หรืออีเมล
            — ใช้ง่าย ครบทุกความสามารถ พร้อมเติบโตไปกับธุรกิจคุณ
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
