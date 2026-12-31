import { getTelemetrySettings, saveTelemetrySettings } from '../telemetry';
import type { LabelDocument } from '../types';

export const STUDIO_SESSION_KEY = 'activelabel.studio.session.v1';
const SESSION_KEY = STUDIO_SESSION_KEY;

export type StudioFeatureKey =
  | 'batchPrint'
  | 'aiDesigner'
  | 'rfidEncode'
  | 'companyTemplates'
  | 'multiAcross'
  | 'serialization';

export interface StudioFeatures {
  batchPrint: boolean;
  aiDesigner: boolean;
  rfidEncode: boolean;
  companyTemplates: boolean;
  multiAcross: boolean;
  serialization: boolean;
}

export interface StudioPlan {
  code: string;
  name: string;
  priceThb: number;
  maxLabels: number; // -1 = unlimited
  maxUsers: number;
  features: StudioFeatures;
  description: string;
  active: boolean;
}

export interface StudioUser {
  id: string;
  orgId: string;
  email: string;
  fullName: string;
  phone?: string;
  role: 'owner' | 'admin' | 'member' | string;
  status: string;
}

export interface RecoveryInfo {
  email: string;
  companyName: string;
  savedLabelsCount: number;
  deletedAt: number;
  purgeAfter: number;
  daysRemaining: number;
}

export interface StudioOrg {
  id: string;
  name: string;
  customerId: string;
  planCode: string;
  status: string;
  upgradeRequestedPlan?: string;
  upgradeNote?: string;
}

export interface StudioEntitlements {
  planCode: string;
  planName: string;
  priceThb: number;
  maxLabels: number;
  usedLabels: number;
  remainingLabels: number;
  maxUsers: number;
  features: StudioFeatures;
  status: string;
  upgradeRequestedPlan: string;
  upgradeNote: string;
  syncedAt: number;
  graceUntil: number;
}

export type OAuthProviderId = 'google' | 'microsoft' | 'line' | 'apple';

export interface OAuthProviderInfo {
  id: OAuthProviderId;
  name: string;
  configured: boolean;
  mode: 'oauth2' | 'local_dev';
}

export interface StudioSession {
  mode: 'account' | 'guest';
  token: string;
  user: StudioUser | null;
  org: StudioOrg | null;
  entitlements: StudioEntitlements;
  provider?: OAuthProviderId | 'password';
  localOnly?: boolean;
  rememberMe?: boolean;
  expiresAt?: number;
}

export interface CloudLabelRecord {
  id: string;
  orgId: string;
  ownerUserId: string;
  visibility: 'personal' | 'company';
  title: string;
  widthMm: number;
  heightMm: number;
  doc: LabelDocument;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_FREE_ENTITLEMENTS: StudioEntitlements = {
  planCode: 'FREE',
  planName: 'Free',
  priceThb: 0,
  maxLabels: 10,
  usedLabels: 0,
  remainingLabels: 10,
  maxUsers: 1,
  features: {
    batchPrint: false,
    aiDesigner: false,
    rfidEncode: false,
    companyTemplates: false,
    multiAcross: true,
    serialization: true,
  },
  status: 'ACTIVE',
  upgradeRequestedPlan: '',
  upgradeNote: '',
  syncedAt: 0,
  graceUntil: 0,
};

export const FALLBACK_PLANS: StudioPlan[] = [
  {
    code: 'FREE',
    name: 'Free',
    priceThb: 0,
    maxLabels: 10,
    maxUsers: 1,
    features: {
      batchPrint: false,
      aiDesigner: false,
      rfidEncode: false,
      companyTemplates: false,
      multiAcross: true,
      serialization: true,
    },
    description: 'Single-user starter plan: up to 10 saved labels with 1-bit thermal printing, barcodes, QR, and serialization.',
    active: true,
  },
  {
    code: 'PRO',
    name: 'Pro',
    priceThb: 490,
    maxLabels: -1,
    maxUsers: 1,
    features: {
      batchPrint: true,
      aiDesigner: true,
      rfidEncode: false,
      companyTemplates: false,
      multiAcross: true,
      serialization: true,
    },
    description: 'Unlimited labels with CSV/Excel Batch Print and AI Label Designer.',
    active: true,
  },
  {
    code: 'TEAM',
    name: 'Team / Enterprise',
    priceThb: 1490,
    maxLabels: -1,
    maxUsers: 10,
    features: {
      batchPrint: true,
      aiDesigner: true,
      rfidEncode: true,
      companyTemplates: true,
      multiAcross: true,
      serialization: true,
    },
    description: 'Multi-user organization workspace with Company Template Library, RFID EPC encoding, and unlimited labels.',
    active: true,
  },
];

export const FEATURE_LABELS: Record<StudioFeatureKey, string> = {
  batchPrint: 'Batch Print (CSV / Excel)',
  aiDesigner: 'AI Label Designer',
  rfidEncode: 'RFID EPC Encoding',
  companyTemplates: 'Company Template Library',
  multiAcross: 'Multi-Across Layout (2–4/row)',
  serialization: 'Serialization & Last Counter',
};

function apiBase(): string {
  return (getTelemetrySettings().endpoint || 'http://127.0.0.1:4180').replace(/\/+$/, '');
}

export function loadStudioSession(): StudioSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StudioSession;
    if (!parsed || (parsed.mode !== 'account' && parsed.mode !== 'guest')) return null;
    return {
      ...parsed,
      entitlements: parsed.entitlements || { ...DEFAULT_FREE_ENTITLEMENTS },
    };
  } catch {
    return null;
  }
}

export function saveStudioSession(session: StudioSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
    } else if (session.rememberMe === false) {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function createGuestSession(): StudioSession {
  const session: StudioSession = {
    mode: 'guest',
    token: '',
    user: null,
    org: null,
    entitlements: { ...DEFAULT_FREE_ENTITLEMENTS },
    localOnly: true,
  };
  saveStudioSession(session);
  return session;
}

export function hasStudioFeature(session: StudioSession | null, feature: StudioFeatureKey): boolean {
  const ent = session?.entitlements || DEFAULT_FREE_ENTITLEMENTS;
  return Boolean(ent.features?.[feature]);
}

export function getEffectiveLabelCount(session: StudioSession | null, localSavedCount: number): number {
  if (session?.mode === 'account') {
    return Math.max(session.entitlements?.usedLabels ?? 0, localSavedCount);
  }
  return localSavedCount;
}

export function isQuotaFull(session: StudioSession | null, localSavedCount: number): boolean {
  const ent = session?.entitlements || DEFAULT_FREE_ENTITLEMENTS;
  if (ent.maxLabels === -1) return false;
  return getEffectiveLabelCount(session, localSavedCount) >= ent.maxLabels;
}

export function canCreateStudioLabel(session: StudioSession | null, localSavedCount: number): boolean {
  return !isQuotaFull(session, localSavedCount);
}

export interface StudioApiError extends Error {
  status?: number;
  code?: string;
  entitlements?: StudioEntitlements;
  feature?: string;
  recovery?: RecoveryInfo;
}

async function studioFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${apiBase()}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Request failed (${res.status})`) as StudioApiError;
    err.status = res.status;
    err.code = data.code;
    err.entitlements = data.entitlements;
    err.feature = data.feature;
    err.recovery = data.recovery;
    throw err;
  }
  return data as T;
}

export async function registerStudioAccount(payload: {
  fullName: string;
  companyName: string;
  email: string;
  password: string;
  phone?: string;
  restoreData?: boolean;
  discardBackup?: boolean;
  rememberMe?: boolean;
}): Promise<StudioSession & { restored?: boolean; restoredLabelsCount?: number }> {
  const rememberMe = payload.rememberMe !== false;
  const res = await studioFetch<{
    ok: true;
    restored?: boolean;
    restoredLabelsCount?: number;
    token: string;
    expiresAt?: number;
    user: StudioUser;
    org: StudioOrg;
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/register', { method: 'POST', body: { ...payload, rememberMe } });

  if (res.org.customerId) {
    saveTelemetrySettings({
      customerId: res.org.customerId,
      customerName: res.org.name,
    });
  }
  const session: StudioSession = {
    mode: 'account',
    token: res.token,
    user: res.user,
    org: res.org,
    entitlements: res.entitlements,
    localOnly: false,
    rememberMe,
    expiresAt: res.expiresAt,
  };
  saveStudioSession(session);
  return { ...session, restored: res.restored, restoredLabelsCount: res.restoredLabelsCount };
}

export async function restoreStudioAccount(payload: {
  email: string;
  password: string;
}): Promise<StudioSession & { restored: boolean; restoredLabelsCount: number }> {
  const res = await studioFetch<{
    ok: true;
    restored: boolean;
    restoredLabelsCount: number;
    token: string;
    user: StudioUser;
    org: StudioOrg;
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/restore', { method: 'POST', body: payload });

  if (res.org.customerId) {
    saveTelemetrySettings({
      customerId: res.org.customerId,
      customerName: res.org.name,
    });
  }
  const session: StudioSession = {
    mode: 'account',
    token: res.token,
    user: res.user,
    org: res.org,
    entitlements: res.entitlements,
    localOnly: false,
  };
  saveStudioSession(session);
  return { ...session, restored: res.restored, restoredLabelsCount: res.restoredLabelsCount };
}

export async function updateStudioProfile(
  session: StudioSession,
  payload: { fullName: string; companyName: string; phone?: string },
): Promise<StudioSession> {
  const res = await studioFetch<{
    ok: true;
    user: StudioUser;
    org: StudioOrg;
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/profile', {
    method: 'POST',
    token: session.token,
    body: payload,
  });
  if (res.org.customerId) {
    saveTelemetrySettings({
      customerId: res.org.customerId,
      customerName: res.org.name,
    });
  }
  const updated: StudioSession = {
    ...session,
    user: res.user,
    org: res.org,
    entitlements: res.entitlements,
    localOnly: false,
  };
  saveStudioSession(updated);
  return updated;
}

export async function changeStudioPassword(
  session: StudioSession,
  payload: { currentPassword: string; newPassword: string },
): Promise<{ ok: true; revokedOtherSessions: number; message: string }> {
  return studioFetch<{ ok: true; revokedOtherSessions: number; message: string }>(
    '/api/v2/studio/change-password',
    {
      method: 'POST',
      token: session.token,
      body: payload,
    },
  );
}

export async function cancelStudioMembership(
  session: StudioSession,
  payload: { currentPassword?: string; confirmText: string; reason?: string },
): Promise<{ ok: true; deletedAt: number; purgeAfter: number; retentionDays: number; backedUpLabels: number }> {
  const res = await studioFetch<{
    ok: true;
    deletedAt: number;
    purgeAfter: number;
    retentionDays: number;
    backedUpLabels: number;
  }>('/api/v2/studio/cancel-membership', {
    method: 'POST',
    token: session.token,
    body: payload,
  });
  saveStudioSession(null);
  return res;
}

export async function loginStudioAccount(payload: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<StudioSession> {
  const rememberMe = payload.rememberMe !== false;
  const res = await studioFetch<{
    ok: true;
    token: string;
    expiresAt?: number;
    user: StudioUser;
    org: StudioOrg;
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/login', { method: 'POST', body: { ...payload, rememberMe } });

  if (res.org.customerId) {
    saveTelemetrySettings({
      customerId: res.org.customerId,
      customerName: res.org.name,
    });
  }
  const session: StudioSession = {
    mode: 'account',
    token: res.token,
    user: res.user,
    org: res.org,
    entitlements: res.entitlements,
    localOnly: false,
    rememberMe,
    expiresAt: res.expiresAt,
  };
  saveStudioSession(session);
  return session;
}

export async function logoutStudioAccount(session: StudioSession | null): Promise<void> {
  if (session?.mode === 'account' && session.token) {
    try {
      await studioFetch('/api/v2/studio/logout', { method: 'POST', token: session.token });
    } catch {
      // ignore network error on logout
    }
  }
  saveStudioSession(null);
}

export async function refreshStudioSession(session: StudioSession): Promise<StudioSession> {
  if (session.mode !== 'account' || !session.token) return session;
  try {
    const res = await studioFetch<{
      ok: true;
      user: StudioUser;
      org: StudioOrg;
      entitlements: StudioEntitlements;
      expiresAt?: number;
    }>('/api/v2/studio/me', { token: session.token });
    const updated: StudioSession = {
      ...session,
      user: res.user,
      org: res.org,
      entitlements: res.entitlements,
      expiresAt: res.expiresAt ?? session.expiresAt,
      localOnly: false,
    };
    saveStudioSession(updated);
    return updated;
  } catch (err) {
    const e = err as StudioApiError;
    if (e.status === 401 || e.status === 403) {
      saveStudioSession(null);
      throw err;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const graceUntil = session.entitlements?.graceUntil || 0;
    if (e.status === undefined && graceUntil > nowSec) {
      return { ...session, localOnly: true };
    }
    saveStudioSession(null);
    throw err;
  }
}

export async function fetchStudioPlans(): Promise<StudioPlan[]> {
  try {
    const res = await studioFetch<{ ok: true; plans: StudioPlan[] }>('/api/v2/studio/plans');
    return Array.isArray(res.plans) && res.plans.length > 0 ? res.plans : FALLBACK_PLANS;
  } catch {
    return FALLBACK_PLANS;
  }
}

export async function listCloudLabels(
  session: StudioSession,
): Promise<{ labels: CloudLabelRecord[]; entitlements: StudioEntitlements }> {
  const res = await studioFetch<{
    ok: true;
    labels: CloudLabelRecord[];
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/labels', { token: session.token });
  saveStudioSession({ ...session, entitlements: res.entitlements, localOnly: false });
  return { labels: res.labels, entitlements: res.entitlements };
}

export async function saveCloudLabel(
  session: StudioSession,
  doc: LabelDocument,
  visibility: 'personal' | 'company' = 'personal',
): Promise<{ label: CloudLabelRecord; entitlements: StudioEntitlements }> {
  const res = await studioFetch<{
    ok: true;
    label: CloudLabelRecord;
    entitlements: StudioEntitlements;
  }>('/api/v2/studio/labels', {
    method: 'POST',
    token: session.token,
    body: {
      id: doc.id,
      title: doc.title,
      doc,
      visibility,
    },
  });
  saveStudioSession({ ...session, entitlements: res.entitlements, localOnly: false });
  return { label: res.label, entitlements: res.entitlements };
}

export async function deleteCloudLabel(
  session: StudioSession,
  labelId: string,
): Promise<StudioEntitlements> {
  const res = await studioFetch<{ ok: true; entitlements: StudioEntitlements }>(
    `/api/v2/studio/labels/${encodeURIComponent(labelId)}`,
    { method: 'DELETE', token: session.token },
  );
  saveStudioSession({ ...session, entitlements: res.entitlements, localOnly: false });
  return res.entitlements;
}

export async function submitUpgradeRequest(
  session: StudioSession,
  targetPlan: string,
  note = '',
): Promise<StudioEntitlements> {
  const res = await studioFetch<{ ok: true; entitlements: StudioEntitlements }>(
    '/api/v2/studio/upgrade-request',
    {
      method: 'POST',
      token: session.token,
      body: { targetPlan, note },
    },
  );
  saveStudioSession({ ...session, entitlements: res.entitlements, localOnly: false });
  return res.entitlements;
}

const FALLBACK_OAUTH_PROVIDERS: OAuthProviderInfo[] = [
  { id: 'google', name: 'Google', configured: false, mode: 'local_dev' },
  { id: 'microsoft', name: 'Microsoft', configured: false, mode: 'local_dev' },
  { id: 'line', name: 'LINE', configured: false, mode: 'local_dev' },
  { id: 'apple', name: 'Apple', configured: false, mode: 'local_dev' },
];

export async function fetchOAuthProviders(): Promise<OAuthProviderInfo[]> {
  try {
    const res = await studioFetch<{ ok: true; providers: OAuthProviderInfo[] }>(
      '/api/v2/studio/oauth/providers',
    );
    return Array.isArray(res.providers) && res.providers.length > 0
      ? res.providers
      : FALLBACK_OAUTH_PROVIDERS;
  } catch {
    return FALLBACK_OAUTH_PROVIDERS;
  }
}

export async function startStudioOAuth(
  provider: OAuthProviderId,
  rememberMe = true,
): Promise<{ authUrl: string }> {
  const res = await studioFetch<{ ok: true; authUrl: string }>('/api/v2/studio/oauth/start', {
    method: 'POST',
    body: { provider, rememberMe },
  });
  if (!res.authUrl) throw new Error('OAuth authorization URL is missing.');
  return { authUrl: res.authUrl };
}

const oauthExchangeCache = new Map<string, Promise<StudioSession>>();

export function exchangeStudioOAuthCode(code: string): Promise<StudioSession> {
  const cleanCode = String(code || '').trim();
  const cached = oauthExchangeCache.get(cleanCode);
  if (cached) return cached;

  const promise = (async () => {
    const res = await studioFetch<{
      ok: true;
      token: string;
      expiresAt?: number;
      user: StudioUser;
      org: StudioOrg;
      entitlements: StudioEntitlements;
      provider: OAuthProviderId;
      rememberMe?: boolean;
    }>('/api/v2/studio/oauth/exchange', {
      method: 'POST',
      body: { code: cleanCode },
    });

    if (res.org.customerId) {
      saveTelemetrySettings({
        customerId: res.org.customerId,
        customerName: res.org.name,
      });
    }
    const rememberMe = res.rememberMe !== false;
    const session: StudioSession = {
      mode: 'account',
      token: res.token,
      user: res.user,
      org: res.org,
      entitlements: res.entitlements,
      provider: res.provider,
      localOnly: false,
      rememberMe,
      expiresAt: res.expiresAt,
    };
    saveStudioSession(session);
    return session;
  })();

  oauthExchangeCache.set(cleanCode, promise);
  promise.catch(() => {
    if (oauthExchangeCache.get(cleanCode) === promise) oauthExchangeCache.delete(cleanCode);
  });
  return promise;
}

export async function completeOAuthLogin(payload: {
  provider: OAuthProviderId;
  email: string;
  fullName: string;
  companyName?: string;
  rememberMe?: boolean;
}): Promise<StudioSession> {
  const rememberMe = payload.rememberMe !== false;
  const res = await studioFetch<{
    ok: true;
    token: string;
    expiresAt?: number;
    user: StudioUser;
    org: StudioOrg;
    entitlements: StudioEntitlements;
    provider: OAuthProviderId;
    rememberMe?: boolean;
  }>('/api/v2/studio/oauth/complete', {
    method: 'POST',
    body: { ...payload, rememberMe },
  });

  if (res.org.customerId) {
    saveTelemetrySettings({
      customerId: res.org.customerId,
      customerName: res.org.name,
    });
  }
  const session: StudioSession = {
    mode: 'account',
    token: res.token,
    user: res.user,
    org: res.org,
    entitlements: res.entitlements,
    provider: res.provider,
    localOnly: false,
    rememberMe,
    expiresAt: res.expiresAt,
  };
  saveStudioSession(session);
  return session;
}

export async function requestStudioPasswordReset(email: string): Promise<{
  ok: true;
  message: string;
  devPreviewCode?: string;
}> {
  return studioFetch<{ ok: true; message: string; devPreviewCode?: string }>(
    '/api/v2/studio/forgot-password',
    { method: 'POST', body: { email } },
  );
}

export async function confirmStudioPasswordReset(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: true; message: string }> {
  return studioFetch<{ ok: true; message: string }>(
    '/api/v2/studio/reset-password',
    { method: 'POST', body: payload },
  );
}
