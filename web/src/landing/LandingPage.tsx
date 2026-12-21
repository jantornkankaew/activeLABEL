import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  Building2,
  Check,
  Cpu,
  Layers,
  Printer,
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

const PREVIEW_IDS: Array<{ id: string; label: string }> = [
  { id: 'retail-50x25', label: 'ราคาสินค้า' },
  { id: 'ship-100x150', label: 'ใบปะหน้าขนส่ง' },
  { id: 'food-60x40', label: 'อาหาร & อย.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenAuth,
  onContinueLocal,
  onQuickDemoLogin,
}) => {
  const [plans, setPlans] = useState<StudioPlan[]>(FALLBACK_PLANS);
  const [activePreviewId, setActivePreviewId] = useState<string>('retail-50x25');
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  useEffect(() => {
    fetchStudioPlans().then(setPlans).catch(() => {});
  }, []);

  const previewTemplate = useMemo(() => {
    return (
      INDUSTRY_TEMPLATES.find((t) => t.id === activePreviewId) ??
      INDUSTRY_TEMPLATES[0]
    );
  }, [activePreviewId]);

  const previewSize = useMemo(() => {
    const w = Math.max(1, previewTemplate.doc.width);
    const h = Math.max(1, previewTemplate.doc.height);
    const maxW = 360;
    const maxH = 240;
    const scale = Math.min(maxW / w, maxH / h);
    return {
      widthPx: Math.round(w * scale),
      heightPx: Math.round(h * scale),
    };
  }, [previewTemplate]);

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
      {/* Sticky Top Navbar */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#top" style={{ textDecoration: 'none' }}>
            <BrandLogo />
          </a>

          <nav className="lp-nav-links" aria-label="Landing Navigation">
            <a href="#features">ความสามารถ</a>
            <a href="#standards">มาตรฐานการพิมพ์</a>
            <a href="#pricing">แพ็กเกจราคา</a>
            <a href="#get-started">สำหรับองค์กร</a>
          </nav>

          <div className="lp-nav-cta">
            <button
              type="button"
              className="lp-btn lp-btn-ghost"
              onClick={() => onOpenAuth('login')}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              className="lp-btn lp-btn-primary"
              onClick={() => onOpenAuth('register', 'FREE')}
            >
              สมัครใช้งานฟรี
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main id="top">
        <section className="lp-section lp-hero">
          <div>
            <div className="lp-eyebrow">
              <span className="lp-eyebrow-dot" />
              <span>Universal Auto-ID &amp; Thermal Label Platform</span>
            </div>
            <h1>
              ออกแบบและพิมพ์ฉลากบาร์โค้ดระดับอุตสาหกรรม{' '}
              <span>คมชัด 1-Bit</span> ทุกเครื่องพิมพ์
            </h1>
            <p className="lp-hero-sub">
              <strong>activeLABEL Studio</strong> แพลตฟอร์มออกแบบฉลากขนาดมิลลิเมตรจริง
              พร้อมตรวจสอบคุณภาพบาร์โค้ด 203 / 300 DPI จัดวาง 2–4 ดวงต่อแถว
              พิมพ์รันเลขต่อเนื่อง และออกแบบด้วย AI — ทำงานได้ต่อเนื่องแม้ไม่มีอินเทอร์เน็ต
            </p>

            <div className="lp-hero-actions">
              <button
                type="button"
                className="lp-btn lp-btn-primary lp-btn-lg"
                onClick={() => onOpenAuth('register', 'FREE')}
              >
                <span>เริ่มต้นใช้งานฟรี (10 ฉลาก)</span>
                <ArrowRight size={17} />
              </button>
              <button
                type="button"
                className="lp-btn lp-btn-outline lp-btn-lg"
                onClick={onContinueLocal}
              >
                ทดลองใช้งานทันที
              </button>
            </div>

            <div className="lp-hero-meta">
              <span className="lp-hero-meta-item">
                <Check size={14} color="#6EB43F" /> ไม่ต้องใช้บัตรเครดิต
              </span>
              <span className="lp-hero-meta-item">
                <Check size={14} color="#6EB43F" /> สมัครแล้วเริ่มออกแบบได้ทันที
              </span>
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
              <div style={{ color: '#b91c1c', fontSize: 12.5, marginTop: 8 }}>{demoError}</div>
            )}
          </div>

          {/* Interactive Live Vector Preview Card */}
          <div className="lp-preview-card" aria-label="Live Label Preview">
            <div className="lp-preview-top">
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                ตัวอย่างฉลากจริง (Vector mm)
              </span>
              <div className="lp-preview-tabs" role="tablist">
                {PREVIEW_IDS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={activePreviewId === item.id}
                    className={`lp-preview-tab ${activePreviewId === item.id ? 'active' : ''}`}
                    onClick={() => setActivePreviewId(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lp-preview-stage">
              <div className="lp-label-frame">
                <LabelSvgRenderer
                  doc={previewTemplate.doc}
                  widthPx={previewSize.widthPx}
                  heightPx={previewSize.heightPx}
                />
              </div>
            </div>

            <div className="lp-preview-badges">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="lp-chip green">
                  <ShieldCheck size={13} /> {previewTemplate.doc.settings.dpi} DPI Crisp
                </span>
                <span className="lp-chip blue">1-Bit Lossless Z64</span>
              </div>
              <span className="lp-chip slate">
                {previewTemplate.doc.width} × {previewTemplate.doc.height} mm
              </span>
            </div>
          </div>
        </section>

        {/* Hardware & Standards Strip */}
        <section id="standards" className="lp-strip" aria-label="Hardware Standards">
          <div className="lp-strip-inner">
            <div className="lp-strip-item">
              <Printer size={17} color="#008CD2" /> ZPL II · TSPL · EPL Native
            </div>
            <div className="lp-strip-item">
              <Barcode size={17} color="#008CD2" /> 203 / 300 / 600 DPI Exact
            </div>
            <div className="lp-strip-item">
              <Ruler size={17} color="#6EB43F" /> Paper vs Label mm จริง
            </div>
            <div className="lp-strip-item">
              <Layers size={17} color="#6EB43F" /> จัดวาง 2–4 ดวงต่อแถว
            </div>
            <div className="lp-strip-item">
              <ShieldCheck size={17} color="#008CD2" /> พิมพ์ต่อเนื่องไม่พึ่งคลาวด์
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section id="features" className="lp-section">
          <div className="lp-sec-head">
            <div className="lp-sec-kicker">Core Capabilities</div>
            <h2>ครบทุกเครื่องมือสำหรับงานพิมพ์ฉลากจริงในโรงงานและร้านค้า</h2>
            <p>
              ออกแบบครั้งเดียวได้ทั้งหน้าจอพรีวิวที่ตรงกับงานพิมพ์จริง
              และการส่งออกข้อมูล 1-Bit ขนาดเล็กที่สุดไปยังเครื่องพิมพ์บาร์โค้ด
            </p>
          </div>

          <div className="lp-feat-grid">
            <article className="lp-feat-card">
              <div className="lp-feat-ico">
                <Ruler size={21} />
              </div>
              <h3>Canvas ขนาดมิลลิเมตร &amp; Multi-Across</h3>
              <p>
                แยก Paper Size และ Label Size ชัดเจน กำหนดขอบ Left/Right/Top/Bottom
                และ Gap ระหว่างดวง พร้อมคำนวณจำนวน 2, 3, 4 ดวงต่อแถวอัตโนมัติ
              </p>
            </article>

            <article className="lp-feat-card">
              <div className="lp-feat-ico green">
                <Barcode size={21} />
              </div>
              <h3>วิเคราะห์คุณภาพบาร์โค้ด 1-Bit</h3>
              <p>
                ตรวจค่า X-dimension, mil, dots/module, Quiet Zone
                และจำลองการอ่านบาร์โค้ด/QR จากภาพ 1-Bit ก่อนสั่งพิมพ์จริง
              </p>
            </article>

            <article className="lp-feat-card">
              <div className="lp-feat-ico">
                <Cpu size={21} />
              </div>
              <h3>Serialization &amp; Batch CSV/Excel</h3>
              <p>
                รันเลข Serial อัตโนมัติพร้อมบันทึกเลขล่าสุดไว้พิมพ์ต่อรอบหน้า
                และรองรับพิมพ์จำนวนมากจากตาราง CSV/Excel ในแพ็กเกจ Pro
              </p>
            </article>

            <article className="lp-feat-card">
              <div className="lp-feat-ico green">
                <Sparkles size={21} />
              </div>
              <h3>AI Label Designer</h3>
              <p>
                สั่งสร้างหรือปรับฉลากด้วยข้อความ หรืออัปโหลดรูปตัวอย่างฉลาก
                เพื่อให้ AI จัดวางองค์ประกอบ ฟอนต์ และบาร์โค้ดให้ทันที
              </p>
            </article>

            <article className="lp-feat-card">
              <div className="lp-feat-ico">
                <Radio size={21} />
              </div>
              <h3>RAIN UHF RFID &amp; GS1</h3>
              <p>
                รองรับโครงสร้าง SGTIN-96 / SSCC-96 พร้อมฐานข้อมูลกันเลข EPC ซ้ำ
                และแยกการตรวจ Encode กับการตรวจงานพิมพ์ออกจากกัน
              </p>
            </article>

            <article className="lp-feat-card">
              <div className="lp-feat-ico green">
                <Users size={21} />
              </div>
              <h3>เริ่มแบบ 1:1 ขยายสู่ Team &amp; ERP ได้ทันที</h3>
              <p>
                วันนี้สมัครใช้งานแบบเดี่ยวได้ในคลิกเดียว พร้อมโครงสร้าง Company
                Template Library และเชื่อมต่อระบบสั่งซื้อม้วนสติกเกอร์อัตโนมัติ
              </p>
            </article>
          </div>
        </section>

        {/* Live Dynamic Pricing Plans */}
        <section id="pricing" className="lp-section" style={{ paddingTop: 18 }}>
          <div className="lp-sec-head">
            <div className="lp-sec-kicker">Packages &amp; Pricing</div>
            <h2>เลือกแพ็กเกจที่เหมาะกับขนาดงานของคุณ</h2>
            <p>
              ข้อมูลแพ็กเกจและโควตาซิงก์สดจากระบบบริหารจัดการกลางของ activeLABEL
              เริ่มฟรีได้เลยและอัปเกรดได้ทุกเมื่อ
            </p>
          </div>

          <div className="lp-price-grid">
            {plans.map((p) => {
              const isPro = p.code === 'PRO';
              return (
                <div key={p.code} className={`lp-price-card ${isPro ? 'featured' : ''}`}>
                  <div className="lp-price-head">
                    <h3>{p.name}</h3>
                    {isPro && <span className="lp-chip green">แนะนำ</span>}
                    {p.code === 'TEAM' && (
                      <span className="lp-chip blue">
                        <Building2 size={12} /> องค์กร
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
                            <Check size={15} color="#6EB43F" />
                          ) : (
                            <X size={14} color="#cbd5e1" />
                          )}
                          <span>{FEATURE_LABELS[k]}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    className={`lp-btn ${
                      isPro ? 'lp-btn-green' : p.code === 'FREE' ? 'lp-btn-primary' : 'lp-btn-outline'
                    }`}
                    style={{ width: '100%', marginTop: 4 }}
                    onClick={() => onOpenAuth('register', p.code)}
                  >
                    {p.code === 'FREE' ? 'สมัครใช้งานฟรี' : `เริ่มต้นด้วย ${p.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom CTA Banner */}
        <section id="get-started" className="lp-section" style={{ paddingTop: 12 }}>
          <div className="lp-cta-banner">
            <div>
              <h2>พร้อมยกระดับงานพิมพ์ฉลากของบริษัทคุณหรือยัง?</h2>
              <p>
                สร้างบัญชีฟรีเพื่อเริ่มออกแบบและบันทึกฉลากของคุณได้ทันที
                หรือเข้าสู่ระบบด้วยบัญชีบริษัท / บัญชี Demo เพื่อสำรวจทุกฟีเจอร์
              </p>
            </div>
            <div className="lp-cta-btns">
              <button
                type="button"
                className="lp-btn lp-btn-white lp-btn-lg"
                onClick={() => onOpenAuth('register', 'FREE')}
              >
                สร้างบัญชีฟรี
              </button>
              <button
                type="button"
                className="lp-btn lp-btn-trans lp-btn-lg"
                onClick={() => onOpenAuth('login')}
              >
                เข้าสู่ระบบ
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <BrandLogo />
          <div>© {new Date().getFullYear()} activeLABEL Enterprise Co., Ltd. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};
