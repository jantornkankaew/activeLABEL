import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, RotateCcw, Trash2 } from 'lucide-react';
import {
  completeOAuthLogin,
  confirmStudioPasswordReset,
  createGuestSession,
  fetchOAuthProviders,
  loginStudioAccount,
  registerStudioAccount,
  requestStudioPasswordReset,
  restoreStudioAccount,
  startStudioOAuth,
  type OAuthProviderId,
  type OAuthProviderInfo,
  type RecoveryInfo,
  type StudioApiError,
  type StudioSession,
} from './studioAuth';
import './auth.css';

interface AuthFormPanelProps {
  initialTab?: 'login' | 'register';
  preselectedPlan?: string;
  sessionNotice?: string | null;
  onTabChange?: (tab: 'login' | 'register') => void;
  onAuthenticated: (session: StudioSession) => void;
}

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.59H1.28a12 12 0 0 0 0 10.82l4.01-3.11z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4.01 3.11C6.23 6.86 8.88 4.75 12 4.75z"
    />
  </svg>
);

const MicrosoftIcon = () => (
  <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
    <rect x="1" y="1" width="9" height="9" fill="#F25022" />
    <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
    <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
    <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
  </svg>
);

const LineIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true">
    <path d="M12 3C6.48 3 2 6.58 2 11c0 3.96 3.55 7.27 8.34 7.89.32.07.76.22.87.5.1.25.06.64.03.89l-.14.84c-.04.25-.2.99.87.54 1.07-.45 5.79-3.41 7.9-5.84C21.37 14.12 22 12.64 22 11c0-4.42-4.48-8-10-8zm-3.6 10.6H6.6a.45.45 0 0 1-.45-.45V9.1a.45.45 0 1 1 .9 0v3.6h1.35a.45.45 0 1 1 0 .9zm1.73-.45a.45.45 0 1 1-.9 0V9.1a.45.45 0 1 1 .9 0v4.05zm4.18 0a.45.45 0 0 1-.81.27l-1.95-2.65v2.38a.45.45 0 1 1-.9 0V9.1a.45.45 0 0 1 .81-.27l1.95 2.65V9.1a.45.45 0 1 1 .9 0v4.05zm3.33-2.48a.45.45 0 1 1 0 .9h-1.35v1.13h1.35a.45.45 0 1 1 0 .9h-1.8a.45.45 0 0 1-.45-.45V9.1c0-.25.2-.45.45-.45h1.8a.45.45 0 1 1 0 .9h-1.35v1.12h1.35z" />
  </svg>
);

const AppleIcon = () => (
  <svg width="15" height="17" viewBox="0 0 17 20" fill="#ffffff" aria-hidden="true">
    <path d="M13.97 10.61c-.02-2.25 1.84-3.33 1.92-3.38-1.05-1.53-2.68-1.74-3.26-1.76-1.38-.14-2.71.82-3.41.82-.71 0-1.8-.8-2.96-.78-1.52.02-2.93.89-3.71 2.25-1.58 2.74-.4 6.8 1.14 9.02.75 1.09 1.65 2.31 2.83 2.27 1.14-.05 1.57-.73 2.94-.73 1.37 0 1.76.73 2.96.71 1.22-.02 1.99-1.11 2.73-2.2.86-1.26 1.22-2.48 1.24-2.54-.03-.01-2.4-.92-2.42-3.68zM11.73 4.02c.63-.76 1.05-1.82.93-2.88-.9.04-2 .6-2.65 1.36-.58.67-1.09 1.75-.95 2.78 1.01.08 2.04-.51 2.67-1.26z" />
  </svg>
);

const SAMPLE_ACCOUNTS: Record<
  OAuthProviderId,
  Array<{ name: string; email: string; company: string; initials: string }>
> = {
  google: [
    { name: 'Nattapong S.', email: 'nattapong.work@gmail.com', company: 'SiamPack Logistics', initials: 'NS' },
    { name: 'Pimchanok K.', email: 'pimchanok@thaiherb.co.th', company: 'ThaiHerb Organics', initials: 'PK' },
  ],
  microsoft: [
    { name: 'Somchai Chaiyo', email: 'somchai@activegroup.onmicrosoft.com', company: 'Active Group Enterprise', initials: 'SC' },
    { name: 'Wipa Rattanakorn', email: 'wipa@bkkwarehouse.co.th', company: 'BKK Cold Chain', initials: 'WR' },
  ],
  line: [
    { name: 'Arisa Store', email: 'arisa.shop@line.me', company: 'Arisa Bakery & Coffee', initials: 'AS' },
    { name: 'Kittipong Shop', email: 'kittipong.pack@line.me', company: 'KP Express Shop', initials: 'KS' },
  ],
  apple: [
    { name: 'Nicha P.', email: 'nicha@icloud.com', company: 'Nicha Boutique', initials: 'NP' },
    { name: 'Thanawat R.', email: 'thanawat.r@icloud.com', company: 'TR Apparel Studio', initials: 'TR' },
  ],
};

const PROVIDER_META: Record<OAuthProviderId, { label: string; color: string }> = {
  google: { label: 'Google', color: '#4285F4' },
  microsoft: { label: 'Microsoft', color: '#00A4EF' },
  line: { label: 'LINE', color: '#06C755' },
  apple: { label: 'Apple', color: '#0F172A' },
};

export const AuthFormPanel: React.FC<AuthFormPanelProps> = ({
  initialTab = 'login',
  preselectedPlan,
  sessionNotice = null,
  onTabChange,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>(initialTab);
  const [providers, setProviders] = useState<OAuthProviderInfo[]>([]);
  const [activeOAuth, setActiveOAuth] = useState<OAuthProviderId | null>(null);
  const [oauthEmail, setOauthEmail] = useState('');
  const [oauthName, setOauthName] = useState('');
  const [oauthCompany, setOauthCompany] = useState('');

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resetMode, setResetMode] = useState<'none' | 'request' | 'verify'>('none');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [devResetCode, setDevResetCode] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [recoveryInfo, setRecoveryInfo] = useState<RecoveryInfo | null>(null);
  const [recoverySource, setRecoverySource] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oauthError, setOAuthError] = useState<string | null>(null);
  const [oauthRedirecting, setOAuthRedirecting] = useState<OAuthProviderId | null>(null);

  useEffect(() => {
    setTab(initialTab);
    setError(null);
    setOAuthError(null);
    setOAuthRedirecting(null);
    setSuccessMsg(null);
    setRecoveryInfo(null);
    setResetMode('none');
    setActiveOAuth(null);
  }, [initialTab]);

  useEffect(() => {
    fetchOAuthProviders().then(setProviders).catch(() => {});
  }, []);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (tab === 'register') {
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        setError('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร และมีทั้งตัวอักษรและตัวเลข');
        return;
      }
      if (password !== confirmPassword) {
        setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
        return;
      }
    }
    setBusy(true);
    try {
      if (tab === 'login') {
        onAuthenticated(await loginStudioAccount({ email, password, rememberMe }));
      } else {
        onAuthenticated(
          await registerStudioAccount({
            fullName,
            companyName: companyName || fullName,
            email,
            password,
            rememberMe: true,
          }),
        );
      }
    } catch (err) {
      const e = err as StudioApiError;
      if (e.code === 'ACCOUNT_RECOVERABLE' && e.recovery) {
        setRecoverySource(tab);
        setRecoveryInfo(e.recovery);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreAccount = async () => {
    if (!recoveryInfo) return;
    setError(null);
    setBusy(true);
    try {
      const sess =
        recoverySource === 'register'
          ? await registerStudioAccount({
              fullName: fullName || recoveryInfo.companyName,
              companyName: companyName || recoveryInfo.companyName,
              email: email || recoveryInfo.email,
              password,
              restoreData: true,
            })
          : await restoreStudioAccount({
              email: email || recoveryInfo.email,
              password,
            });
      setRecoveryInfo(null);
      onAuthenticated(sess);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardAndRegister = async () => {
    if (!recoveryInfo) return;
    setError(null);
    setBusy(true);
    try {
      const sess = await registerStudioAccount({
        fullName: fullName || recoveryInfo.companyName,
        companyName: companyName || fullName,
        email: email || recoveryInfo.email,
        password,
        discardBackup: true,
      });
      setRecoveryInfo(null);
      onAuthenticated(sess);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOAuthConfirm = async (payload: {
    provider: OAuthProviderId;
    email: string;
    fullName: string;
    companyName?: string;
  }) => {
    setError(null);
    setOAuthError(null);
    setBusy(true);
    try {
      const sess = await completeOAuthLogin(payload);
      onAuthenticated(sess);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOAuthClick = async (providerId: OAuthProviderId) => {
    setError(null);
    setOAuthError(null);
    let providerInfo = providers.find((p) => p.id === providerId);
    if (!providerInfo) {
      try {
        const fresh = await fetchOAuthProviders();
        setProviders(fresh);
        providerInfo = fresh.find((p) => p.id === providerId);
      } catch {
        setOAuthError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อตรวจสอบการตั้งค่า OAuth ได้ กรุณาลองใหม่อีกครั้ง');
        return;
      }
    }

    if (providerId !== 'google' && providerInfo?.mode !== 'oauth2') {
      setActiveOAuth(providerId);
      return;
    }

    if (providerId === 'google' && providerInfo?.mode !== 'oauth2') {
      setOAuthError(
        'Google Sign-In ยังไม่ได้ตั้งค่าบนเซิร์ฟเวอร์ กรุณาตั้งค่า GOOGLE_CLIENT_ID และ GOOGLE_CLIENT_SECRET แล้วลองใหม่',
      );
      return;
    }

    setOAuthRedirecting(providerId);
    try {
      const { authUrl } = await startStudioOAuth(providerId, true);
      window.location.assign(authUrl);
    } catch (err) {
      const code = (err as StudioApiError)?.code;
      if (code === 'OAUTH_NOT_CONFIGURED') {
        setOAuthError(
          'Google Sign-In ยังไม่ได้ตั้งค่าบนเซิร์ฟเวอร์ กรุณาตั้งค่า GOOGLE_CLIENT_ID และ GOOGLE_CLIENT_SECRET แล้วลองใหม่',
        );
      } else if (code === 'OAUTH_NOT_IMPLEMENTED') {
        setOAuthError('ผู้ให้บริการนี้ยังไม่รองรับ OAuth 2.0 กรุณาดำเนินการด้วยอีเมลหรือ Google');
      } else {
        setOAuthError(err instanceof Error ? err.message : String(err));
      }
      setOAuthRedirecting(null);
    }
  };

  const switchTab = (next: 'login' | 'register') => {
    setTab(next);
    setError(null);
    setSuccessMsg(null);
    setRecoveryInfo(null);
    setResetMode('none');
    onTabChange?.(next);
  };

  const fillDemo = () => {
    setActiveOAuth(null);
    switchTab('login');
    setEmail('demo@siamfresh.co.th');
    setPassword('demo1234');
    setConfirmPassword('');
  };

  const activeProviderInfo = providers.find((p) => p.id === activeOAuth);

  // 10-Day Account Recovery Card View
  if (recoveryInfo) {
    const purgeDateStr = new Date(recoveryInfo.purgeAfter * 1000).toLocaleDateString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    return (
      <div className="sa-form">
        <button
          type="button"
          className="sa-link-btn"
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          onClick={() => {
            setRecoveryInfo(null);
            setError(null);
          }}
        >
          <ArrowLeft size={14} /> กลับไปหน้าก่อนหน้า
        </button>

        <div className="sa-recovery-card">
          <div>
            <span className="sa-badge amber" style={{ marginBottom: 6 }}>สำรองข้อมูลไว้ 10 วัน</span>
            <h3 style={{ margin: '4px 0 0', fontSize: 16.5, color: '#0f172a' }}>
              พบบัญชีที่ยกเลิกและยังกู้คืนได้
            </h3>
            <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
              บัญชี <strong>{recoveryInfo.email}</strong> ยังมีข้อมูลฉลากสำรองอยู่ก่อนลบถาวรในวันที่{' '}
              <strong>{purgeDateStr}</strong>
            </p>
          </div>

          <div className="sa-recovery-meta">
            <div>
              <div style={{ color: '#64748b', fontSize: 11 }}>บริษัท / องค์กร</div>
              <strong style={{ color: '#0f172a' }}>{recoveryInfo.companyName}</strong>
            </div>
            <div>
              <div style={{ color: '#64748b', fontSize: 11 }}>ฉลากที่สำรองไว้</div>
              <strong style={{ color: '#0369a1' }}>{recoveryInfo.savedLabelsCount} ฉลาก</strong>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ color: '#64748b', fontSize: 11 }}>เวลาที่เหลือก่อนลบถาวร</div>
              <strong style={{ color: '#b45309' }}>เหลืออีก {recoveryInfo.daysRemaining} วัน</strong>
            </div>
          </div>

          {error && <div className="sa-error">{error}</div>}

          <button
            type="button"
            className="sa-btn-green"
            disabled={busy}
            onClick={() => void handleRestoreAccount()}
          >
            <RotateCcw size={15} />
            {busy ? 'กำลังกู้คืนข้อมูล...' : 'กู้คืนบัญชีและข้อมูลเดิมทั้งหมด'}
          </button>

          {recoverySource === 'register' && (
            <button
              type="button"
              className="sa-btn-danger"
              disabled={busy}
              onClick={() => void handleDiscardAndRegister()}
            >
              <Trash2 size={14} />
              ลบข้อมูลสำรองและเริ่มบัญชีใหม่
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2-Step Forgot / Reset Password View
  if (resetMode !== 'none') {
    return (
      <div className="sa-form">
        <button
          type="button"
          className="sa-link-btn"
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          onClick={() => {
            setResetMode('none');
            setError(null);
            setDevResetCode(null);
          }}
        >
          <ArrowLeft size={14} /> กลับไปหน้าเข้าสู่ระบบ
        </button>

        <div className="sa-consent-box">
          <strong style={{ fontSize: 15, color: '#0f172a' }}>
            {resetMode === 'request' ? 'รีเซ็ตรหัสผ่าน' : 'กรอกรหัสยืนยัน 6 หลักและตั้งรหัสผ่านใหม่'}
          </strong>
          <div style={{ fontSize: 12.5, color: '#64748b', lineHeight: 1.5 }}>
            {resetMode === 'request'
              ? 'กรอกอีเมลที่ลงทะเบียนไว้ เพื่อรับรหัสยืนยัน 6 หลัก (อายุ 15 นาที, ใช้ได้ครั้งเดียว)'
              : `ระบบส่งรหัสยืนยันสำหรับ ${resetEmail} แล้ว (หากไม่ได้รับ สามารถขอจากผู้ดูแลระบบ ERP ได้)`}
          </div>

          {resetMode === 'request' ? (
            <form
              className="sa-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setBusy(true);
                try {
                  const res = await requestStudioPasswordReset(resetEmail);
                  setDevResetCode(res.devPreviewCode || null);
                  setResetMode('verify');
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="sa-field">
                <label htmlFor="sa-rst-email">อีเมลที่ลงทะเบียน</label>
                <input
                  id="sa-rst-email"
                  type="email"
                  className="sa-input"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                />
              </div>
              {error && <div className="sa-error">{error}</div>}
              <button type="submit" className="sa-btn-primary" disabled={busy}>
                {busy ? 'กำลังส่งรหัส...' : 'ขอรหัสยืนยัน 6 หลัก'}
              </button>
            </form>
          ) : (
            <form
              className="sa-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                if (resetNewPass.length < 8 || !/[A-Za-z]/.test(resetNewPass) || !/[0-9]/.test(resetNewPass)) {
                  setError('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร และมีทั้งตัวอักษรและตัวเลข');
                  return;
                }
                if (resetNewPass !== resetConfirmPass) {
                  setError('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
                  return;
                }
                setBusy(true);
                try {
                  await confirmStudioPasswordReset({
                    email: resetEmail,
                    code: resetCode,
                    newPassword: resetNewPass,
                  });
                  setEmail(resetEmail);
                  setPassword('');
                  setResetCode('');
                  setResetNewPass('');
                  setResetConfirmPass('');
                  setDevResetCode(null);
                  setResetMode('none');
                  setSuccessMsg('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่ (Session เก่าทั้งหมดถูกออกจากระบบแล้ว)');
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {devResetCode && (
                <div className="sa-info">
                  Local Dev Preview OTP: <strong style={{ letterSpacing: '0.12em' }}>{devResetCode}</strong>
                </div>
              )}
              <div className="sa-field">
                <label htmlFor="sa-rst-code">รหัสยืนยัน 6 หลัก</label>
                <input
                  id="sa-rst-code"
                  className="sa-input"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  maxLength={6}
                  required
                />
              </div>
              <div className="sa-field">
                <label htmlFor="sa-rst-new">รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร + ตัวเลข)</label>
                <input
                  id="sa-rst-new"
                  type="password"
                  className="sa-input"
                  value={resetNewPass}
                  onChange={(e) => setResetNewPass(e.target.value)}
                  placeholder="เช่น MyPass1234"
                  required
                />
              </div>
              <div className="sa-field">
                <label htmlFor="sa-rst-cfm">ยืนยันรหัสผ่านใหม่</label>
                <input
                  id="sa-rst-cfm"
                  type="password"
                  className="sa-input"
                  value={resetConfirmPass}
                  onChange={(e) => setResetConfirmPass(e.target.value)}
                  placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
                  required
                />
              </div>
              {error && <div className="sa-error">{error}</div>}
              <button type="submit" className="sa-btn-primary" disabled={busy}>
                {busy ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Social OAuth Account Picker / Consent View
  if (activeOAuth) {
    const meta = PROVIDER_META[activeOAuth];
    const samples = SAMPLE_ACCOUNTS[activeOAuth];
    return (
      <div className="sa-form">
        <button
          type="button"
          className="sa-link-btn"
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          onClick={() => {
            setActiveOAuth(null);
            setError(null);
          }}
        >
          <ArrowLeft size={14} /> กลับไปเลือกวิธีอื่น
        </button>

        <div className="sa-consent-box">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 14.5, color: '#0f172a' }}>
              เชื่อมต่อด้วย {meta.label}
            </strong>
            <span className="sa-badge amber">
              {activeProviderInfo?.mode === 'oauth2' ? 'OAuth 2.0' : 'Local Dev Mode'}
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.45 }}>
            เลือกบัญชี {meta.label} เพื่อเข้าสู่ระบบหรือสร้างบัญชี <strong>Free (10 ฉลาก)</strong> ให้อัตโนมัติ
            {activeProviderInfo?.mode !== 'oauth2' && ' (ตั้งค่า Client ID ในเซิร์ฟเวอร์เมื่อขึ้น Production)'}
          </div>

          {samples.map((acc) => (
            <button
              key={acc.email}
              type="button"
              className="sa-quick-acct"
              disabled={busy}
              onClick={() =>
                void handleOAuthConfirm({
                  provider: activeOAuth,
                  email: acc.email,
                  fullName: acc.name,
                  companyName: acc.company,
                })
              }
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span className="sa-avatar" style={{ background: meta.color }}>
                  {acc.initials}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{acc.name}</div>
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>{acc.email} · {acc.company}</div>
                </div>
              </div>
              <span style={{ fontSize: 12, fontWeight: 600, color: '#008cd2', flexShrink: 0 }}>เลือก</span>
            </button>
          ))}

          <div className="sa-divider">หรือระบุบัญชี {meta.label} เอง</div>

          <form
            className="sa-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleOAuthConfirm({
                provider: activeOAuth,
                email: oauthEmail,
                fullName: oauthName || oauthEmail.split('@')[0],
                companyName: oauthCompany || oauthName,
              });
            }}
          >
            <div className="sa-field">
              <label htmlFor="sa-oa-email">อีเมล {meta.label}</label>
              <input
                id="sa-oa-email"
                type="email"
                className="sa-input"
                value={oauthEmail}
                onChange={(e) => setOauthEmail(e.target.value)}
                placeholder={`name@${activeOAuth === 'line' ? 'line.me' : activeOAuth === 'apple' ? 'icloud.com' : 'gmail.com'}`}
                required
              />
            </div>
            <div className="sa-grid-2">
              <div className="sa-field">
                <label htmlFor="sa-oa-name">ชื่อแสดง</label>
                <input
                  id="sa-oa-name"
                  className="sa-input"
                  value={oauthName}
                  onChange={(e) => setOauthName(e.target.value)}
                  placeholder="ชื่อ-นามสกุล"
                  required
                />
              </div>
              <div className="sa-field">
                <label htmlFor="sa-oa-co">ชื่อบริษัท/ร้าน</label>
                <input
                  id="sa-oa-co"
                  className="sa-input"
                  value={oauthCompany}
                  onChange={(e) => setOauthCompany(e.target.value)}
                  placeholder="(ไม่บังคับ)"
                />
              </div>
            </div>
            {error && <div className="sa-error">{error}</div>}
            <button type="submit" className="sa-btn-primary" disabled={busy}>
              {busy ? 'กำลังเชื่อมต่อ...' : `อนุญาตและเข้าสู่ระบบด้วย ${meta.label}`}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      {sessionNotice && (
        <div className="sa-notice-banner" role="alert">
          <span>{sessionNotice}</span>
        </div>
      )}

      {preselectedPlan && preselectedPlan !== 'FREE' && tab === 'register' && (
        <div className="sa-info">
          คุณเลือกแพ็กเกจ <strong>{preselectedPlan}</strong> — เริ่มสมัครฟรีได้ทันทีแล้วกดขออัปเกรดเป็น{' '}
          <strong>{preselectedPlan}</strong> ภายใน Studio ได้เลย
        </div>
      )}

      {oauthError && (
        <div className="sa-error" role="alert">
          {oauthError}
        </div>
      )}

      {/* Social OAuth Buttons */}
      <div className="sa-oauth-stack" aria-label="Social Sign-In Options">
        <button
          type="button"
          className="sa-oauth-btn"
          disabled={busy || oauthRedirecting !== null}
          onClick={() => void handleOAuthClick('google')}
        >
          <GoogleIcon />
          <span>{oauthRedirecting === 'google' ? 'กำลังไปที่ Google...' : 'ดำเนินการต่อด้วย Google'}</span>
        </button>

        <div className="sa-oauth-row">
          <button
            type="button"
            className="sa-oauth-btn"
            disabled={busy || oauthRedirecting !== null}
            onClick={() => void handleOAuthClick('microsoft')}
          >
            <MicrosoftIcon />
            <span>Microsoft</span>
          </button>
          <button
            type="button"
            className="sa-oauth-btn sa-oauth-line"
            disabled={busy || oauthRedirecting !== null}
            onClick={() => void handleOAuthClick('line')}
          >
            <LineIcon />
            <span>LINE</span>
          </button>
          <button
            type="button"
            className="sa-oauth-btn sa-oauth-apple"
            disabled={busy || oauthRedirecting !== null}
            onClick={() => void handleOAuthClick('apple')}
          >
            <AppleIcon />
            <span>Apple</span>
          </button>
        </div>
      </div>

      <div className="sa-divider">หรือดำเนินการด้วยอีเมล</div>

      <div className="sa-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'login'}
          className={`sa-tab ${tab === 'login' ? 'active' : ''}`}
          onClick={() => switchTab('login')}
        >
          เข้าสู่ระบบ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'register'}
          className={`sa-tab ${tab === 'register' ? 'active' : ''}`}
          onClick={() => switchTab('register')}
        >
          สมัครสมาชิกฟรี
        </button>
      </div>

      <form className="sa-form" onSubmit={handleEmailSubmit}>
        {tab === 'register' && (
          <div className="sa-grid-2">
            <div className="sa-field">
              <label htmlFor="sa-fullname">ชื่อ-นามสกุล</label>
              <input
                id="sa-fullname"
                className="sa-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="สมชาย ใจดี"
                required
              />
            </div>
            <div className="sa-field">
              <label htmlFor="sa-company">ชื่อบริษัท / ร้านค้า</label>
              <input
                id="sa-company"
                className="sa-input"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="บริษัท ตัวอย่าง จำกัด"
              />
            </div>
          </div>
        )}

        <div className="sa-field">
          <label htmlFor="sa-email">อีเมล (Email Address)</label>
          <input
            id="sa-email"
            type="email"
            className="sa-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            required
          />
        </div>

        <div className="sa-field">
          <div className="sa-link-row">
            <label htmlFor="sa-password">รหัสผ่าน (Password)</label>
            {tab === 'login' && (
              <button
                type="button"
                className="sa-link-btn"
                onClick={() => {
                  setResetEmail(email);
                  setResetMode('request');
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                ลืมรหัสผ่าน?
              </button>
            )}
          </div>
          <div className="sa-input-wrap">
            <input
              id="sa-password"
              type={showPassword ? 'text' : 'password'}
              className="sa-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === 'register' ? 'อย่างน้อย 8 ตัวอักษร (ตัวอักษร+ตัวเลข)' : 'กรอกรหัสผ่าน'}
              minLength={tab === 'register' ? 8 : undefined}
              required
            />
            <button
              type="button"
              className="sa-eye-btn"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          {tab === 'register' && password.length > 0 && (
            <div
              className={`sa-strength ${
                password.length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password) ? 'ok' : ''
              }`}
            >
              {password.length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password)
                ? '✓ รหัสผ่านแข็งแรงปลอดภัย'
                : 'ต้องมีอย่างน้อย 8 ตัวอักษร และมีทั้งตัวอักษรและตัวเลข'}
            </div>
          )}
        </div>

        {tab === 'register' && (
          <div className="sa-field">
            <label htmlFor="sa-confirm-password">ยืนยันรหัสผ่าน (Confirm Password)</label>
            <div className="sa-input-wrap">
              <input
                id="sa-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                className="sa-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="กรอกรหัสผ่านอีกครั้ง"
                minLength={8}
                required
              />
              <button
                type="button"
                className="sa-eye-btn"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
              >
                {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
        )}

        {tab === 'login' && (
          <label className="sa-remember-row" htmlFor="sa-remember-me">
            <input
              id="sa-remember-me"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>จำการเข้าสู่ระบบไว้บนเครื่องนี้ (เปิดครั้งถัดไปเข้า Studio ทันที)</span>
          </label>
        )}

        {successMsg && <div className="sa-success">{successMsg}</div>}
        {error && <div className="sa-error">{error}</div>}

        <button type="submit" className="sa-btn-primary" disabled={busy}>
          {busy
            ? 'กำลังดำเนินการ...'
            : tab === 'login'
              ? 'เข้าสู่ระบบ'
              : 'สมัครสมาชิก & เริ่มใช้งานฟรี'}
        </button>
      </form>

      <div className="sa-foot-links">
        <button type="button" className="sa-foot-link" onClick={fillDemo}>
          ทดลองด้วยบัญชี Demo
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="sa-foot-link"
          onClick={() => onAuthenticated(createGuestSession())}
        >
          ใช้งานบนเครื่องทันที (Local)
        </button>
      </div>
    </>
  );
};
