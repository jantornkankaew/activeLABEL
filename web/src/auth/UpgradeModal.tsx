import React, { useEffect, useState } from 'react';
import { Check, Lock, X } from 'lucide-react';
import {
  FALLBACK_PLANS,
  FEATURE_LABELS,
  fetchStudioPlans,
  submitUpgradeRequest,
  type StudioFeatureKey,
  type StudioPlan,
  type StudioSession,
} from './studioAuth';
import './auth.css';

interface UpgradeModalProps {
  session: StudioSession | null;
  reason?: string;
  onClose: () => void;
  onSessionUpdated: (session: StudioSession) => void;
  onOpenAuth: () => void;
}

const FEATURE_ORDER: StudioFeatureKey[] = [
  'multiAcross',
  'serialization',
  'batchPrint',
  'aiDesigner',
  'rfidEncode',
  'companyTemplates',
];

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  session,
  reason,
  onClose,
  onSessionUpdated,
  onOpenAuth,
}) => {
  const [plans, setPlans] = useState<StudioPlan[]>(FALLBACK_PLANS);
  const [note, setNote] = useState('');
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchStudioPlans().then(setPlans).catch(() => {});
  }, []);

  const currentCode = session?.entitlements?.planCode || 'FREE';
  const pendingPlan = session?.entitlements?.upgradeRequestedPlan || '';

  const requestPlan = async (planCode: string) => {
    if (!session || session.mode !== 'account') {
      onClose();
      onOpenAuth();
      return;
    }
    setBusyPlan(planCode);
    setError(null);
    setMessage(null);
    try {
      const nextEnt = await submitUpgradeRequest(session, planCode, note);
      onSessionUpdated({ ...session, entitlements: nextEnt });
      setMessage(`Upgrade request for ${planCode} sent! An admin will activate it shortly.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <div className="sa-backdrop" role="dialog" aria-modal="true" aria-label="Upgrade Studio Package">
      <div className="sa-modal wide">
        <div className="sa-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={18} color="#008CD2" />
              <h2 className="sa-title">Upgrade Your activeLABEL Studio Plan</h2>
            </div>
            <p className="sa-sub">
              {reason || 'Unlock unlimited labels, Batch CSV/Excel print, AI Label Designer, and Team Template Library.'}
            </p>
          </div>
          <button type="button" className="sa-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {pendingPlan && (
          <div className="sa-info">
            Pending upgrade request: <strong>{pendingPlan}</strong>. You can continue editing and printing your existing labels while waiting for activation.
          </div>
        )}
        {message && <div className="sa-success">{message}</div>}
        {error && <div className="sa-error">{error}</div>}

        <div className="sa-plans-grid">
          {plans.map((p) => {
            const isCurrent = p.code === currentCode;
            const isRec = p.code === 'PRO' && currentCode === 'FREE';
            return (
              <div
                key={p.code}
                className={`sa-plan-card ${isCurrent ? 'current' : ''} ${isRec ? 'recommended' : ''}`}
              >
                <div className="sa-plan-name">
                  <span>{p.name}</span>
                  {isCurrent && <span className="sa-badge blue">Current</span>}
                  {!isCurrent && isRec && <span className="sa-badge green">Recommended</span>}
                </div>
                <div className="sa-plan-price">
                  {p.priceThb > 0 ? `฿${p.priceThb.toLocaleString()}` : '฿0'}
                  <span> / month</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4 }}>{p.description}</div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>
                  {p.maxLabels === -1 ? 'Unlimited saved labels' : `Up to ${p.maxLabels} saved labels`} · {p.maxUsers} user{p.maxUsers > 1 ? 's' : ''}
                </div>
                <ul className="sa-plan-list">
                  {FEATURE_ORDER.map((k) => {
                    const on = Boolean(p.features?.[k]);
                    return (
                      <li key={k} className={on ? '' : 'off'}>
                        {on ? <Check size={14} color="#6EB43F" /> : <X size={13} color="#cbd5e1" />}
                        <span>{FEATURE_LABELS[k]}</span>
                      </li>
                    );
                  })}
                </ul>
                {isCurrent ? (
                  <button type="button" className="sa-btn-secondary" disabled>
                    Active Plan
                  </button>
                ) : (
                  <button
                    type="button"
                    className={isRec ? 'sa-btn-green' : 'sa-btn-primary'}
                    disabled={busyPlan !== null}
                    onClick={() => requestPlan(p.code)}
                  >
                    {busyPlan === p.code
                      ? 'Sending...'
                      : session?.mode === 'account'
                        ? `Request ${p.name}`
                        : 'Sign In to Upgrade'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="sa-field">
          <label htmlFor="sa-upg-note">Optional note for Admin (e.g., team size or PO reference)</label>
          <input
            id="sa-upg-note"
            className="sa-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Need Batch CSV & AI Designer for packing line..."
          />
        </div>
      </div>
    </div>
  );
};
