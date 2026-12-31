import crypto from 'node:crypto';
import { pqHashHex, createPqSigner, safeEqualHex, logSecurityEvent } from './security.mjs';

const FEATURE_KEYS = [
  'batchPrint',
  'aiDesigner',
  'rfidEncode',
  'companyTemplates',
  'multiAcross',
  'serialization',
];

const SESSION_TTL_SEC = 30 * 24 * 3600;
const SHORT_SESSION_TTL_SEC = 12 * 3600;
const SLIDING_RENEW_THRESHOLD_SEC = 20 * 86400;
const GRACE_TTL_SEC = 14 * 24 * 3600;
const BACKUP_RETENTION_DAYS = 10;
const BACKUP_RETENTION_SEC = BACKUP_RETENTION_DAYS * 86400;

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function httpError(message, status = 400, code = 'BAD_REQUEST', extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

const PQ_SCRYPT_OPTS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPassword(password) {
  const salt = crypto.randomBytes(32).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64, PQ_SCRYPT_OPTS).toString('hex');
  return `scrypt32k:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const parts = stored.split(':');
  if (parts.length === 3 && parts[0] === 'scrypt32k') {
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex) return false;
    const derived = crypto.scryptSync(String(password), salt, 64, PQ_SCRYPT_OPTS);
    const expected = Buffer.from(keyHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  // Backward-compatible legacy scrypt verification
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const val = JSON.parse(raw);
    return val && typeof val === 'object' ? val : fallback;
  } catch {
    return fallback;
  }
}

function normalizeFeatures(input = {}) {
  const out = {};
  for (const k of FEATURE_KEYS) {
    out[k] = Boolean(input[k]);
  }
  return out;
}

function formatPlan(row) {
  if (!row) return null;
  return {
    code: row.code,
    name: row.name,
    priceThb: Number(row.price_thb || 0),
    maxLabels: Number(row.max_labels),
    maxUsers: Number(row.max_users || 1),
    features: normalizeFeatures(parseJsonSafe(row.features_json, {})),
    description: row.description || '',
    active: Boolean(row.active),
    updatedAt: Number(row.updated_at || 0),
  };
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    orgId: row.org_id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone || '',
    role: row.role,
    status: row.status,
    deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
    purgeAfter: row.purge_after ? Number(row.purge_after) : null,
    lastLoginAt: row.last_login_at ? Number(row.last_login_at) : null,
    createdAt: Number(row.created_at || 0),
  };
}

function formatOrg(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    customerId: row.customer_id || '',
    planCode: row.plan_code,
    maxLabelsOverride: row.max_labels_override === null || row.max_labels_override === undefined ? null : Number(row.max_labels_override),
    featuresOverride: row.features_override_json ? parseJsonSafe(row.features_override_json, null) : null,
    status: row.status,
    upgradeRequestedPlan: row.upgrade_requested_plan || '',
    upgradeNote: row.upgrade_note || '',
    deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
    purgeAfter: row.purge_after ? Number(row.purge_after) : null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function formatLabel(row) {
  if (!row) return null;
  return {
    id: row.id,
    orgId: row.org_id,
    ownerUserId: row.owner_user_id,
    visibility: row.visibility || 'personal',
    title: row.title,
    widthMm: Number(row.width_mm || 50),
    heightMm: Number(row.height_mm || 30),
    doc: parseJsonSafe(row.doc_json, {}),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateStrongPassword(password) {
  const pw = String(password || '');
  if (pw.length < 8) {
    throw httpError('Password must be at least 8 characters with letters and numbers.', 400, 'WEAK_PASSWORD');
  }
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
    throw httpError('Password must include both letters and numbers.', 400, 'WEAK_PASSWORD');
  }
}

function createSession(tokenTarget, sqlite, userId, orgId, ttlSec = SESSION_TTL_SEC) {
  const rawToken = crypto.randomBytes(64).toString('hex'); // 512-bit entropy
  const tokenHash = pqHashHex(rawToken);
  const ts = nowSec();
  sqlite
    .prepare('INSERT INTO studio_sessions (token, user_id, org_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(tokenHash, userId, orgId, ts + ttlSec, ts);
  return rawToken;
}

export function createStudioAuthService(db, engine, { seed = false, fetchImpl = null } = {}) {
  const { sqlite, tx, plain, plainAll } = db;
  const pqSigner = createPqSigner();
  const oauthFetch = fetchImpl || globalThis.fetch;

  function buildSignableEntitlement(ent) {
    return {
      planCode: ent.planCode,
      maxLabels: ent.maxLabels,
      maxUsers: ent.maxUsers,
      status: ent.status,
      syncedAt: ent.syncedAt,
      graceUntil: ent.graceUntil,
      batchPrint: Boolean(ent.features?.batchPrint),
      aiDesigner: Boolean(ent.features?.aiDesigner),
      rfidEncode: Boolean(ent.features?.rfidEncode),
      companyTemplates: Boolean(ent.features?.companyTemplates),
    };
  }

  function verifyEntitlementSignature(entitlements) {
    if (!entitlements?.pqSignature?.sig) return false;
    return pqSigner.verifyPayload(buildSignableEntitlement(entitlements), entitlements.pqSignature.sig);
  }

  function getCryptoProfile() {
    return {
      hash: 'SHA3-512 (FIPS 202)',
      kdf: 'scrypt-32k (256-bit salt, 512-bit key)',
      tokenBits: 512,
      signature: pqSigner.alg,
    };
  }

  function computeEntitlements(orgId) {
    const org = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgId));
    if (!org) throw httpError('Organization not found', 404, 'ORG_NOT_FOUND');

    const plan = plain(sqlite.prepare('SELECT * FROM studio_plans WHERE code = ?').get(org.plan_code));
    if (!plan) throw httpError(`Plan not found: ${org.plan_code}`, 500, 'PLAN_NOT_FOUND');

    const baseFeatures = normalizeFeatures(parseJsonSafe(plan.features_json, {}));
    const overrideRaw = org.features_override_json ? parseJsonSafe(org.features_override_json, {}) : {};
    const features = { ...baseFeatures };
    for (const k of FEATURE_KEYS) {
      if (typeof overrideRaw[k] === 'boolean') {
        features[k] = overrideRaw[k];
      }
    }

    const maxLabels =
      org.max_labels_override !== null && org.max_labels_override !== undefined
        ? Number(org.max_labels_override)
        : Number(plan.max_labels);

    const countRow = plain(sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_labels WHERE org_id = ?').get(orgId));
    const usedLabels = Number(countRow?.cnt || 0);
    const remainingLabels = maxLabels === -1 ? -1 : Math.max(0, maxLabels - usedLabels);
    const ts = nowSec();

    const ent = {
      planCode: plan.code,
      planName: plan.name,
      priceThb: Number(plan.price_thb || 0),
      maxLabels,
      usedLabels,
      remainingLabels,
      maxUsers: Number(plan.max_users || 1),
      features,
      status: org.status,
      upgradeRequestedPlan: org.upgrade_requested_plan || '',
      upgradeNote: org.upgrade_note || '',
      syncedAt: ts,
      graceUntil: ts + GRACE_TTL_SEC,
    };
    ent.pqSignature = {
      alg: pqSigner.alg,
      sig: pqSigner.signPayload(buildSignableEntitlement(ent)),
    };
    return ent;
  }

  function createSessionRow(userId, orgId, rememberMe = true) {
    const ttlSec = rememberMe === false ? SHORT_SESSION_TTL_SEC : SESSION_TTL_SEC;
    return createSession(null, sqlite, userId, orgId, ttlSec);
  }

  function getSessionExpiresAt(rawToken) {
    const row = sqlite.prepare('SELECT expires_at FROM studio_sessions WHERE token = ?').get(pqHashHex(rawToken));
    return row ? Number(row.expires_at) : null;
  }

  function seedDemoAccount() {
    const demoEmail = 'demo@siamfresh.co.th';
    const existing = sqlite.prepare('SELECT id FROM studio_users WHERE email = ?').get(demoEmail);
    if (existing) return;

    // Ensure matching ERP customer exists
    const preferredCustId = 'cust-siamfresh';
    const foundCust = plain(sqlite.prepare('SELECT id FROM customers WHERE id = ?').get(preferredCustId));
    let customerId = foundCust?.id || '';
    if (!customerId) {
      const firstCust = plain(sqlite.prepare('SELECT id FROM customers ORDER BY created_at ASC LIMIT 1').get());
      if (firstCust && firstCust.id.toLowerCase().includes('siam')) {
        customerId = firstCust.id;
      } else {
        const created = engine.upsertCustomer({
          id: preferredCustId,
          name: 'SiamFresh Foods Co., Ltd.',
          email: demoEmail,
          zone: 'BKK-Central',
          creditLimit: 250000,
          termsDays: 30,
          tier: 'STANDARD',
        });
        customerId = created.customerId;
      }
    }

    const ts = nowSec();
    const orgId = 'ORG-DEMO-SIAMFRESH';
    const userId = 'USR-DEMO-OWNER';
    tx(() => {
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO studio_orgs (id, name, customer_id, plan_code, status, created_at, updated_at)
           VALUES (?, ?, ?, 'FREE', 'ACTIVE', ?, ?)`,
        )
        .run(orgId, 'SiamFresh Foods Co., Ltd.', customerId, ts, ts);
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO studio_users (id, org_id, email, password_hash, full_name, role, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'owner', 'ACTIVE', ?)`,
        )
        .run(userId, orgId, demoEmail, hashPassword('demo1234'), 'Nattapong (Demo Owner)', ts);
    });
  }

  if (seed) {
    seedDemoAccount();
  }

  function buildRecoveryInfo(userRow, orgRow, ts = nowSec()) {
    const countRow = plain(sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_labels WHERE org_id = ?').get(orgRow.id));
    const savedLabelsCount = Number(countRow?.cnt || 0);
    const purgeAfter = Number(orgRow.purge_after || 0);
    const daysRemaining = Math.max(1, Math.ceil((purgeAfter - ts) / 86400));
    return {
      email: userRow.email,
      companyName: orgRow.name,
      savedLabelsCount,
      deletedAt: Number(orgRow.deleted_at || userRow.deleted_at || 0),
      purgeAfter,
      daysRemaining,
    };
  }

  function purgeOrgHard(orgId, { actor = 'system', ip = '', reason = 'retention_expired' } = {}) {
    tx(() => {
      sqlite.prepare('DELETE FROM studio_labels WHERE org_id = ?').run(orgId);
      sqlite.prepare('DELETE FROM studio_sessions WHERE org_id = ?').run(orgId);
      sqlite
        .prepare('DELETE FROM studio_oauth_identities WHERE user_id IN (SELECT id FROM studio_users WHERE org_id = ?)')
        .run(orgId);
      sqlite
        .prepare('DELETE FROM studio_oauth_handoffs WHERE user_id IN (SELECT id FROM studio_users WHERE org_id = ?)')
        .run(orgId);
      sqlite
        .prepare('DELETE FROM studio_password_resets WHERE user_id IN (SELECT id FROM studio_users WHERE org_id = ?)')
        .run(orgId);
      sqlite.prepare('DELETE FROM studio_users WHERE org_id = ?').run(orgId);
      sqlite.prepare('DELETE FROM studio_orgs WHERE id = ?').run(orgId);
    });
    logSecurityEvent(db, 'ACCOUNT_PURGED', actor, ip, `Org ${orgId} permanently purged (${reason})`);
  }

  function purgeExpiredDeletedAccounts(nowOverrideSec) {
    const ts = nowOverrideSec !== undefined ? Number(nowOverrideSec) : nowSec();
    const expiredOrgs = plainAll(
      sqlite
        .prepare("SELECT id, name FROM studio_orgs WHERE status = 'PENDING_DELETE' AND purge_after IS NOT NULL AND purge_after <= ?")
        .all(ts),
    );
    const purgedOrgIds = [];
    for (const org of expiredOrgs) {
      purgeOrgHard(org.id, { actor: 'system', reason: `purge_after <= ${ts}` });
      purgedOrgIds.push(org.id);
    }
    return { ok: true, purgedCount: purgedOrgIds.length, purgedOrgIds };
  }

  function register({ email, password, fullName, companyName, phone = '', restoreData = false, discardBackup = false, rememberMe = true, ip = '' }) {
    purgeExpiredDeletedAccounts();

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanName = String(fullName || '').trim();
    const cleanCompany = String(companyName || '').trim() || cleanName;
    const cleanPhone = String(phone || '').trim().slice(0, 40);

    if (!isValidEmail(cleanEmail)) {
      throw httpError('Please enter a valid email address.', 400, 'INVALID_EMAIL');
    }
    validateStrongPassword(cleanPassword);
    if (!cleanName) {
      throw httpError('Please enter your full name.', 400, 'MISSING_NAME');
    }

    const ts = nowSec();
    const dupUser = plain(sqlite.prepare('SELECT * FROM studio_users WHERE email = ?').get(cleanEmail));
    if (dupUser) {
      const dupOrg = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(dupUser.org_id));
      const isRecoverable =
        dupUser.status === 'PENDING_DELETE' &&
        dupOrg &&
        dupOrg.status === 'PENDING_DELETE' &&
        Number(dupOrg.purge_after || 0) > ts;

      if (isRecoverable) {
        if (restoreData) {
          const restoredLabelsRow = plain(
            sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_labels WHERE org_id = ?').get(dupOrg.id),
          );
          const restoredLabelsCount = Number(restoredLabelsRow?.cnt || 0);
          const token = tx(() => {
            sqlite
              .prepare(
                `UPDATE studio_orgs
                 SET name = ?, status = 'ACTIVE', deleted_at = NULL, purge_after = NULL, updated_at = ?
                 WHERE id = ?`,
              )
              .run(cleanCompany, ts, dupOrg.id);
            sqlite
              .prepare(
                `UPDATE studio_users
                 SET full_name = ?, phone = ?, password_hash = ?, status = 'ACTIVE', deleted_at = NULL, purge_after = NULL, last_login_at = ?
                 WHERE id = ?`,
              )
              .run(cleanName, cleanPhone || dupUser.phone || '', hashPassword(cleanPassword), ts, dupUser.id);
            if (dupOrg.customer_id) {
              sqlite.prepare('UPDATE customers SET name = ? WHERE id = ?').run(cleanCompany, dupOrg.customer_id);
            }
            return createSessionRow(dupUser.id, dupOrg.id, rememberMe);
          });
          logSecurityEvent(db, 'ACCOUNT_RESTORED', cleanEmail, ip, `Restored via register (${restoredLabelsCount} labels)`);
          const org = formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(dupOrg.id)));
          const user = formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(dupUser.id)));
          const entitlements = computeEntitlements(dupOrg.id);
          return { ok: true, restored: true, restoredLabelsCount, token, expiresAt: getSessionExpiresAt(token), user, org, entitlements };
        }
        if (discardBackup) {
          purgeOrgHard(dupOrg.id, { actor: cleanEmail, ip, reason: 'discarded_on_reregister' });
        } else {
          const recovery = buildRecoveryInfo(dupUser, dupOrg, ts);
          throw httpError(
            `บัญชีนี้ถูกยกเลิกและมีข้อมูลสำรอง ${recovery.savedLabelsCount} ฉลาก (เหลืออีก ${recovery.daysRemaining} วัน) ต้องการกู้คืนข้อมูลเดิมหรือไม่?`,
            409,
            'ACCOUNT_RECOVERABLE',
            { recovery },
          );
        }
      } else {
        throw httpError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
      }
    }

    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const customerId = `CUST-ST-${suffix}`;
    const orgId = `ORG-${suffix}`;
    const userId = `USR-${suffix}`;

    const token = tx(() => {
      const createdCust = engine.upsertCustomer({
        id: customerId,
        name: cleanCompany,
        email: cleanEmail,
        zone: 'BKK-Central',
        creditLimit: 50000,
        termsDays: 30,
        tier: 'STANDARD',
      });
      const resolvedCustomerId = createdCust?.customerId || customerId.toLowerCase();

      sqlite
        .prepare(
          `INSERT INTO studio_orgs (id, name, customer_id, plan_code, status, created_at, updated_at)
           VALUES (?, ?, ?, 'FREE', 'ACTIVE', ?, ?)`,
        )
        .run(orgId, cleanCompany, resolvedCustomerId, ts, ts);

      sqlite
        .prepare(
          `INSERT INTO studio_users (id, org_id, email, password_hash, full_name, phone, role, status, last_login_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'owner', 'ACTIVE', ?, ?)`,
        )
        .run(userId, orgId, cleanEmail, hashPassword(cleanPassword), cleanName, cleanPhone, ts, ts);

      return createSessionRow(userId, orgId, rememberMe);
    });

    const org = formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgId)));
    const user = formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userId)));
    const entitlements = computeEntitlements(orgId);

    return { ok: true, token, expiresAt: getSessionExpiresAt(token), user, org, entitlements };
  }

  function login({ email, password, rememberMe = true }) {
    purgeExpiredDeletedAccounts();

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const ts = nowSec();

    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE email = ?').get(cleanEmail));
    if (!userRow || !verifyPassword(cleanPassword, userRow.password_hash)) {
      throw httpError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }
    const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(userRow.org_id));
    if (userRow.status === 'PENDING_DELETE' && orgRow && orgRow.status === 'PENDING_DELETE' && Number(orgRow.purge_after || 0) > ts) {
      const recovery = buildRecoveryInfo(userRow, orgRow, ts);
      throw httpError(
        `บัญชีนี้อยู่ระหว่างรอการลบ (สำรองข้อมูลไว้ ${recovery.savedLabelsCount} ฉลาก · เหลืออีก ${recovery.daysRemaining} วัน) กดกู้คืนเพื่อกลับมาใช้งานได้ทันที`,
        403,
        'ACCOUNT_RECOVERABLE',
        { recovery },
      );
    }
    if (userRow.status !== 'ACTIVE') {
      throw httpError('This user account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
    }
    if (!orgRow || orgRow.status !== 'ACTIVE') {
      throw httpError('This organization account is suspended.', 403, 'ORG_SUSPENDED');
    }

    sqlite.prepare('UPDATE studio_users SET last_login_at = ? WHERE id = ?').run(ts, userRow.id);
    const token = createSessionRow(userRow.id, userRow.org_id, rememberMe);
    const refreshedUser = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userRow.id));

    return {
      ok: true,
      token,
      expiresAt: getSessionExpiresAt(token),
      user: formatUser(refreshedUser),
      org: formatOrg(orgRow),
      entitlements: computeEntitlements(orgRow.id),
    };
  }

  function restoreAccount({ email, password, ip = '' }) {
    purgeExpiredDeletedAccounts();

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const ts = nowSec();

    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE email = ?').get(cleanEmail));
    if (!userRow || !verifyPassword(cleanPassword, userRow.password_hash)) {
      throw httpError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }
    const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(userRow.org_id));
    if (!orgRow || userRow.status !== 'PENDING_DELETE' || orgRow.status !== 'PENDING_DELETE') {
      throw httpError('This account is not pending deletion.', 400, 'NOT_RECOVERABLE');
    }
    if (Number(orgRow.purge_after || 0) <= ts) {
      purgeOrgHard(orgRow.id, { actor: 'system', ip, reason: 'expired_on_restore' });
      throw httpError('The 10-day backup retention period has expired and data was permanently deleted.', 410, 'BACKUP_EXPIRED');
    }

    const countRow = plain(sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_labels WHERE org_id = ?').get(orgRow.id));
    const restoredLabelsCount = Number(countRow?.cnt || 0);

    const token = tx(() => {
      sqlite
        .prepare("UPDATE studio_orgs SET status = 'ACTIVE', deleted_at = NULL, purge_after = NULL, updated_at = ? WHERE id = ?")
        .run(ts, orgRow.id);
      sqlite
        .prepare("UPDATE studio_users SET status = 'ACTIVE', deleted_at = NULL, purge_after = NULL, last_login_at = ? WHERE id = ?")
        .run(ts, userRow.id);
      return createSessionRow(userRow.id, orgRow.id);
    });

    logSecurityEvent(db, 'ACCOUNT_RESTORED', cleanEmail, ip, `Restored via login (${restoredLabelsCount} labels)`);
    return {
      ok: true,
      restored: true,
      restoredLabelsCount,
      token,
      user: formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userRow.id))),
      org: formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgRow.id))),
      entitlements: computeEntitlements(orgRow.id),
    };
  }

  function updateProfile(auth, { fullName, companyName, phone }) {
    const cleanName = String(fullName ?? auth.user.fullName ?? '').trim().slice(0, 120);
    const cleanCompany = String(companyName ?? auth.org.name ?? '').trim().slice(0, 160) || cleanName;
    const cleanPhone = String(phone ?? auth.user.phone ?? '').trim().slice(0, 40);
    if (!cleanName) {
      throw httpError('Please enter your full name.', 400, 'MISSING_NAME');
    }
    const ts = nowSec();
    tx(() => {
      sqlite.prepare('UPDATE studio_users SET full_name = ?, phone = ? WHERE id = ?').run(cleanName, cleanPhone, auth.user.id);
      sqlite.prepare('UPDATE studio_orgs SET name = ?, updated_at = ? WHERE id = ?').run(cleanCompany, ts, auth.org.id);
      if (auth.org.customerId) {
        sqlite.prepare('UPDATE customers SET name = ? WHERE id = ?').run(cleanCompany, auth.org.customerId);
      }
    });
    return {
      ok: true,
      user: formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(auth.user.id))),
      org: formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(auth.org.id))),
      entitlements: computeEntitlements(auth.org.id),
    };
  }

  function changePassword(auth, { currentPassword, newPassword, ip = '' }) {
    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(auth.user.id));
    if (!userRow || !verifyPassword(String(currentPassword || ''), userRow.password_hash)) {
      throw httpError('รหัสผ่านปัจจุบันไม่ถูกต้อง', 401, 'INVALID_CURRENT_PASSWORD');
    }
    validateStrongPassword(newPassword);

    const currentTokenHash = pqHashHex(auth.token);
    let revokedOtherSessions = 0;
    tx(() => {
      sqlite.prepare('UPDATE studio_users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), auth.user.id);
      const delRes = sqlite
        .prepare('DELETE FROM studio_sessions WHERE user_id = ? AND token != ?')
        .run(auth.user.id, currentTokenHash);
      revokedOtherSessions = Number(delRes?.changes || 0);
    });
    logSecurityEvent(db, 'PASSWORD_CHANGED', auth.user.email, ip, `Revoked ${revokedOtherSessions} other sessions`);
    return {
      ok: true,
      revokedOtherSessions,
      message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว และออกจากระบบอุปกรณ์อื่นทั้งหมด',
    };
  }

  function cancelMembership(auth, { currentPassword = '', confirmText = '', reason = '', ip = '' }) {
    const rawConfirm = String(confirmText || '').trim();
    const isConfirmed =
      rawConfirm.toUpperCase() === 'DELETE' || rawConfirm.toLowerCase() === auth.user.email.toLowerCase();
    if (!isConfirmed) {
      throw httpError('กรุณาพิมพ์ DELETE หรืออีเมลของบัญชีเพื่อยืนยันการยกเลิกสมาชิก', 400, 'CONFIRMATION_REQUIRED');
    }

    const oauthCountRow = plain(
      sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_oauth_identities WHERE user_id = ?').get(auth.user.id),
    );
    const isPasswordAccount = Number(oauthCountRow?.cnt || 0) === 0;
    if (isPasswordAccount || currentPassword) {
      const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(auth.user.id));
      if (!userRow || !verifyPassword(String(currentPassword || ''), userRow.password_hash)) {
        throw httpError('รหัสผ่านปัจจุบันไม่ถูกต้อง', 401, 'INVALID_CURRENT_PASSWORD');
      }
    }

    const ts = nowSec();
    const purgeAfter = ts + BACKUP_RETENTION_SEC;
    const countRow = plain(sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_labels WHERE org_id = ?').get(auth.org.id));
    const backedUpLabels = Number(countRow?.cnt || 0);

    tx(() => {
      sqlite
        .prepare("UPDATE studio_orgs SET status = 'PENDING_DELETE', deleted_at = ?, purge_after = ?, updated_at = ? WHERE id = ?")
        .run(ts, purgeAfter, ts, auth.org.id);
      sqlite
        .prepare("UPDATE studio_users SET status = 'PENDING_DELETE', deleted_at = ?, purge_after = ? WHERE org_id = ?")
        .run(ts, purgeAfter, auth.org.id);
      sqlite.prepare('DELETE FROM studio_sessions WHERE org_id = ?').run(auth.org.id);
    });

    logSecurityEvent(
      db,
      'MEMBERSHIP_CANCELLED',
      auth.user.email,
      ip,
      `10-day backup until ${purgeAfter}; ${backedUpLabels} labels; reason=${String(reason || '').slice(0, 120)}`,
    );

    return {
      ok: true,
      deletedAt: ts,
      purgeAfter,
      retentionDays: BACKUP_RETENTION_DAYS,
      backedUpLabels,
    };
  }

  function authenticateDetailed(authHeader) {
    if (!authHeader || typeof authHeader !== 'string') {
      return {
        ok: false,
        status: 401,
        code: 'SESSION_MISSING',
        error: 'กรุณาเข้าสู่ระบบเพื่อใช้งาน',
      };
    }
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return {
        ok: false,
        status: 401,
        code: 'SESSION_MISSING',
        error: 'รูปแบบข้อมูลยืนยันตัวตนไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่',
      };
    }
    const token = match[1].trim();
    if (!token) {
      return {
        ok: false,
        status: 401,
        code: 'SESSION_MISSING',
        error: 'กรุณาเข้าสู่ระบบเพื่อใช้งาน',
      };
    }

    const tokenHash = pqHashHex(token);
    const sess = plain(sqlite.prepare('SELECT * FROM studio_sessions WHERE token = ?').get(tokenHash));
    if (!sess) {
      return {
        ok: false,
        status: 401,
        code: 'SESSION_REVOKED',
        error: 'เซสชันถูกยกเลิกหรือมีการออกจากระบบจากอุปกรณ์อื่น กรุณาเข้าสู่ระบบใหม่',
      };
    }
    const ts = nowSec();
    if (Number(sess.expires_at) < ts) {
      sqlite.prepare('DELETE FROM studio_sessions WHERE token = ?').run(tokenHash);
      return {
        ok: false,
        status: 401,
        code: 'SESSION_EXPIRED',
        error: 'เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่',
      };
    }

    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(sess.user_id));
    const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(sess.org_id));
    if (!userRow || !orgRow) {
      sqlite.prepare('DELETE FROM studio_sessions WHERE token = ?').run(tokenHash);
      return {
        ok: false,
        status: 401,
        code: 'SESSION_REVOKED',
        error: 'ไม่พบบัญชีผู้ใช้งานนี้ในระบบ กรุณาเข้าสู่ระบบใหม่',
      };
    }
    if (userRow.status === 'PENDING_DELETE' || orgRow.status === 'PENDING_DELETE') {
      sqlite.prepare('DELETE FROM studio_sessions WHERE token = ?').run(tokenHash);
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_CANCELLED',
        error: 'บัญชีนี้ถูกยกเลิกแล้ว สามารถเข้าสู่ระบบหรือสมัครใหม่ภายใน 10 วันเพื่อกู้คืนข้อมูล',
      };
    }
    if (userRow.status !== 'ACTIVE' || orgRow.status !== 'ACTIVE') {
      sqlite.prepare('DELETE FROM studio_sessions WHERE token = ?').run(tokenHash);
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
        error: 'บัญชีนี้ถูกระงับการใช้งาน (Locked) กรุณาติดต่อผู้ดูแลระบบ',
      };
    }

    // Gmail-style sliding renewal for remembered sessions (TTL > SHORT_SESSION_TTL_SEC)
    let expiresAt = Number(sess.expires_at);
    const originalTtl = expiresAt - Number(sess.created_at || 0);
    if (originalTtl > SHORT_SESSION_TTL_SEC && expiresAt - ts < SLIDING_RENEW_THRESHOLD_SEC) {
      expiresAt = ts + SESSION_TTL_SEC;
      sqlite.prepare('UPDATE studio_sessions SET expires_at = ? WHERE token = ?').run(expiresAt, tokenHash);
    }

    return {
      ok: true,
      token,
      expiresAt,
      user: formatUser(userRow),
      org: formatOrg(orgRow),
      entitlements: computeEntitlements(orgRow.id),
    };
  }

  function authenticate(authHeader) {
    const res = authenticateDetailed(authHeader);
    if (!res.ok) return null;
    return {
      token: res.token,
      expiresAt: res.expiresAt,
      user: res.user,
      org: res.org,
      entitlements: res.entitlements,
    };
  }

  function logout(token) {
    if (token) {
      sqlite.prepare('DELETE FROM studio_sessions WHERE token = ?').run(pqHashHex(token));
    }
    return { ok: true };
  }

  function listPlans({ includeInactive = false } = {}) {
    const rows = includeInactive
      ? sqlite.prepare('SELECT * FROM studio_plans ORDER BY price_thb ASC, code ASC').all()
      : sqlite.prepare('SELECT * FROM studio_plans WHERE active = 1 ORDER BY price_thb ASC, code ASC').all();
    return plainAll(rows).map(formatPlan);
  }

  function listLabels(auth) {
    const rows = sqlite
      .prepare(
        `SELECT * FROM studio_labels
         WHERE org_id = ? AND (owner_user_id = ? OR visibility = 'company')
         ORDER BY updated_at DESC`,
      )
      .all(auth.org.id, auth.user.id);
    return plainAll(rows).map(formatLabel);
  }

  function upsertLabel(auth, { id, title, doc, visibility = 'personal' }) {
    const entitlements = computeEntitlements(auth.org.id);
    const vis = visibility === 'company' ? 'company' : 'personal';
    if (vis === 'company' && !entitlements.features.companyTemplates) {
      throw httpError(
        'Company Template Library requires a Team / Enterprise package.',
        403,
        'FEATURE_LOCKED',
        { entitlements, feature: 'companyTemplates' },
      );
    }

    const labelId = String(id || '').trim() || `lbl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const docObj = doc && typeof doc === 'object' ? doc : {};
    const cleanTitle = String(title || docObj.title || 'Untitled Label').trim().slice(0, 160);
    const widthMm = Number(docObj.width || 50);
    const heightMm = Number(docObj.height || 30);
    const ts = nowSec();

    const existing = plain(
      sqlite.prepare('SELECT * FROM studio_labels WHERE id = ?').get(labelId),
    );

    if (existing) {
      if (existing.org_id !== auth.org.id) {
        throw httpError('Label ID belongs to another organization.', 403, 'FORBIDDEN');
      }
      if (existing.owner_user_id !== auth.user.id && auth.user.role !== 'owner' && auth.user.role !== 'admin') {
        throw httpError('You do not have permission to overwrite this label.', 403, 'FORBIDDEN');
      }
      sqlite
        .prepare(
          `UPDATE studio_labels
           SET visibility = ?, title = ?, width_mm = ?, height_mm = ?, doc_json = ?, updated_at = ?
           WHERE id = ? AND org_id = ?`,
        )
        .run(vis, cleanTitle, widthMm, heightMm, JSON.stringify({ ...docObj, id: labelId, title: cleanTitle }), ts, labelId, auth.org.id);
    } else {
      if (entitlements.maxLabels !== -1 && entitlements.usedLabels >= entitlements.maxLabels) {
        throw httpError(
          `Label quota reached (${entitlements.usedLabels}/${entitlements.maxLabels}) on the ${entitlements.planName} plan. Delete an existing label or upgrade your package.`,
          403,
          'QUOTA_EXCEEDED',
          { entitlements },
        );
      }
      sqlite
        .prepare(
          `INSERT INTO studio_labels (id, org_id, owner_user_id, visibility, title, width_mm, height_mm, doc_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          labelId,
          auth.org.id,
          auth.user.id,
          vis,
          cleanTitle,
          widthMm,
          heightMm,
          JSON.stringify({ ...docObj, id: labelId, title: cleanTitle }),
          ts,
          ts,
        );
    }

    const saved = formatLabel(plain(sqlite.prepare('SELECT * FROM studio_labels WHERE id = ?').get(labelId)));
    const nextEntitlements = computeEntitlements(auth.org.id);
    return { ok: true, label: saved, entitlements: nextEntitlements };
  }

  function deleteLabel(auth, labelId) {
    const existing = plain(sqlite.prepare('SELECT * FROM studio_labels WHERE id = ? AND org_id = ?').get(labelId, auth.org.id));
    if (!existing) {
      return { ok: true, deleted: false, entitlements: computeEntitlements(auth.org.id) };
    }
    if (existing.owner_user_id !== auth.user.id && auth.user.role !== 'owner' && auth.user.role !== 'admin') {
      throw httpError('Only the label owner or an admin can delete this label.', 403, 'FORBIDDEN');
    }
    sqlite.prepare('DELETE FROM studio_labels WHERE id = ? AND org_id = ?').run(labelId, auth.org.id);
    return { ok: true, deleted: true, entitlements: computeEntitlements(auth.org.id) };
  }

  function requestUpgrade(auth, { targetPlan = 'PRO', note = '' }) {
    const cleanPlan = String(targetPlan || 'PRO').trim().toUpperCase();
    const planExists = sqlite.prepare('SELECT code FROM studio_plans WHERE code = ?').get(cleanPlan);
    if (!planExists) {
      throw httpError(`Unknown plan: ${cleanPlan}`, 400, 'INVALID_PLAN');
    }
    const ts = nowSec();
    sqlite
      .prepare('UPDATE studio_orgs SET upgrade_requested_plan = ?, upgrade_note = ?, updated_at = ? WHERE id = ?')
      .run(cleanPlan, String(note || '').slice(0, 500), ts, auth.org.id);

    return { ok: true, entitlements: computeEntitlements(auth.org.id) };
  }

  /* ============ ADMIN (ERP CONTROL TOWER) ============ */
  function getAdminOverview() {
    const plans = listPlans({ includeInactive: true });
    const orgRows = plainAll(sqlite.prepare('SELECT * FROM studio_orgs ORDER BY created_at DESC').all());
    const userRows = plainAll(sqlite.prepare('SELECT * FROM studio_users ORDER BY created_at DESC').all());
    const users = userRows.map(formatUser);

    const orgs = orgRows.map((o) => {
      const ent = computeEntitlements(o.id);
      const orgUsers = users.filter((u) => u.orgId === o.id);
      const owner = orgUsers.find((u) => u.role === 'owner') || orgUsers[0] || null;
      const purgeDaysRemaining =
        o.status === 'PENDING_DELETE' && o.purge_after
          ? Math.max(0, Math.ceil((Number(o.purge_after) - nowSec()) / 86400))
          : null;
      return {
        ...formatOrg(o),
        purgeDaysRemaining,
        planName: ent.planName,
        priceThb: ent.priceThb,
        maxLabels: ent.maxLabels,
        usedLabels: ent.usedLabels,
        remainingLabels: ent.remainingLabels,
        maxUsers: ent.maxUsers,
        effectiveFeatures: ent.features,
        userCount: orgUsers.length,
        ownerEmail: owner?.email || '-',
        ownerName: owner?.fullName || '-',
      };
    });

    const pendingUpgradeCount = orgs.filter((o) => Boolean(o.upgradeRequestedPlan)).length;
    return { ok: true, plans, orgs, users, pendingUpgradeCount };
  }

  function upsertPlan({ code, name, priceThb = 0, maxLabels = 10, maxUsers = 1, features = {}, description = '', active = true }) {
    const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode) throw httpError('Plan code is required.', 400, 'INVALID_CODE');
    const cleanName = String(name || cleanCode).trim();
    const cleanPrice = Math.max(0, Number(priceThb) || 0);
    const parsedMaxLabels = Number(maxLabels);
    const cleanMaxLabels = Number.isFinite(parsedMaxLabels) ? (parsedMaxLabels < 0 ? -1 : Math.round(parsedMaxLabels)) : 10;
    const cleanMaxUsers = Math.max(1, Math.round(Number(maxUsers) || 1));
    const cleanFeatures = normalizeFeatures(features);
    const ts = nowSec();

    sqlite
      .prepare(
        `INSERT INTO studio_plans (code, name, price_thb, max_labels, max_users, features_json, description, active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           price_thb = excluded.price_thb,
           max_labels = excluded.max_labels,
           max_users = excluded.max_users,
           features_json = excluded.features_json,
           description = excluded.description,
           active = excluded.active,
           updated_at = excluded.updated_at`,
      )
      .run(cleanCode, cleanName, cleanPrice, cleanMaxLabels, cleanMaxUsers, JSON.stringify(cleanFeatures), String(description || ''), active ? 1 : 0, ts);

    return formatPlan(plain(sqlite.prepare('SELECT * FROM studio_plans WHERE code = ?').get(cleanCode)));
  }

  function updateOrgSubscription(orgId, { planCode, maxLabelsOverride, featuresOverride, status, clearUpgradeRequest = false }) {
    const existing = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgId));
    if (!existing) throw httpError('Organization not found', 404, 'ORG_NOT_FOUND');

    const nextPlanCode = planCode ? String(planCode).trim().toUpperCase() : existing.plan_code;
    const planExists = sqlite.prepare('SELECT code FROM studio_plans WHERE code = ?').get(nextPlanCode);
    if (!planExists) throw httpError(`Unknown plan code: ${nextPlanCode}`, 400, 'INVALID_PLAN');

    let nextMaxOverride = existing.max_labels_override;
    if (maxLabelsOverride !== undefined) {
      if (maxLabelsOverride === null || maxLabelsOverride === '') {
        nextMaxOverride = null;
      } else {
        const n = Number(maxLabelsOverride);
        nextMaxOverride = Number.isFinite(n) ? (n < 0 ? -1 : Math.round(n)) : null;
      }
    }

    let nextFeatOverrideJson = existing.features_override_json || '';
    if (featuresOverride !== undefined) {
      if (!featuresOverride || typeof featuresOverride !== 'object' || Object.keys(featuresOverride).length === 0) {
        nextFeatOverrideJson = '';
      } else {
        const clean = {};
        for (const k of FEATURE_KEYS) {
          if (typeof featuresOverride[k] === 'boolean') clean[k] = featuresOverride[k];
        }
        nextFeatOverrideJson = Object.keys(clean).length ? JSON.stringify(clean) : '';
      }
    }

    const nextStatus = status === 'SUSPENDED' ? 'SUSPENDED' : status === 'ACTIVE' ? 'ACTIVE' : existing.status;
    const nextReqPlan = clearUpgradeRequest ? '' : existing.upgrade_requested_plan;
    const nextReqNote = clearUpgradeRequest ? '' : existing.upgrade_note;
    const ts = nowSec();

    sqlite
      .prepare(
        `UPDATE studio_orgs
         SET plan_code = ?, max_labels_override = ?, features_override_json = ?, status = ?, upgrade_requested_plan = ?, upgrade_note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextPlanCode, nextMaxOverride, nextFeatOverrideJson, nextStatus, nextReqPlan, nextReqNote, ts, orgId);

    if (nextStatus === 'SUSPENDED') {
      sqlite.prepare('DELETE FROM studio_sessions WHERE org_id = ?').run(orgId);
      logSecurityEvent(db, 'ORG_SUSPENDED', orgId, '', 'All org sessions revoked');
    }

    const updated = formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgId)));
    return { ok: true, org: updated, entitlements: computeEntitlements(orgId) };
  }

  function updateUserStatus(userId, { status, role }) {
    const existing = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userId));
    if (!existing) throw httpError('User not found', 404, 'USER_NOT_FOUND');
    const nextStatus = status === 'SUSPENDED' ? 'SUSPENDED' : status === 'ACTIVE' ? 'ACTIVE' : existing.status;
    const nextRole = ['owner', 'admin', 'member'].includes(role) ? role : existing.role;
    sqlite.prepare('UPDATE studio_users SET status = ?, role = ? WHERE id = ?').run(nextStatus, nextRole, userId);
    if (nextStatus === 'SUSPENDED') {
      sqlite.prepare('DELETE FROM studio_sessions WHERE user_id = ?').run(userId);
      logSecurityEvent(db, 'USER_SUSPENDED', existing.email, '', 'All user sessions revoked');
    }
    return { ok: true, user: formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userId))) };
  }

  /* ============ OAUTH / SOCIAL SIGN-IN (Google, Microsoft, LINE, Apple) ============ */
  const OAUTH_PROVIDERS = [
    {
      id: 'google',
      name: 'Google',
      envKey: 'GOOGLE_CLIENT_ID',
      secretEnvKey: 'GOOGLE_CLIENT_SECRET',
      implemented: true,
    },
    { id: 'microsoft', name: 'Microsoft', envKey: 'MICROSOFT_CLIENT_ID', implemented: false },
    { id: 'line', name: 'LINE', envKey: 'LINE_CHANNEL_ID', implemented: false },
    { id: 'apple', name: 'Apple', envKey: 'APPLE_CLIENT_ID', implemented: false },
  ];
  const OAUTH_STATE_TTL_SEC = 10 * 60;
  const OAUTH_HANDOFF_TTL_SEC = 2 * 60;

  function oauthProviderConfigured(providerMeta) {
    const clientId = String(process.env[providerMeta.envKey] || '').trim();
    if (!clientId) return false;
    if (providerMeta.secretEnvKey) {
      return Boolean(String(process.env[providerMeta.secretEnvKey] || '').trim());
    }
    return true;
  }

  function getOAuthProviders() {
    return OAUTH_PROVIDERS.map((p) => {
      const configured = oauthProviderConfigured(p);
      return {
        id: p.id,
        name: p.name,
        configured,
        mode: p.implemented && configured ? 'oauth2' : 'local_dev',
      };
    });
  }

  function cleanupOAuthEphemeral(ts = nowSec()) {
    sqlite.prepare('DELETE FROM studio_oauth_states WHERE expires_at <= ?').run(ts);
    sqlite.prepare('DELETE FROM studio_oauth_handoffs WHERE expires_at <= ?').run(ts);
  }

  function requireGoogleOAuthConfig() {
    const providerMeta = OAUTH_PROVIDERS.find((p) => p.id === 'google');
    if (!oauthProviderConfigured(providerMeta)) {
      throw httpError(
        'Google Sign-In is not configured on this server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
        501,
        'OAUTH_NOT_CONFIGURED',
      );
    }
    return {
      clientId: String(process.env.GOOGLE_CLIENT_ID).trim(),
      clientSecret: String(process.env.GOOGLE_CLIENT_SECRET).trim(),
    };
  }

  function startOAuth({ provider = 'google', redirectUri, returnOrigin, rememberMe = true }) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    const providerMeta = OAUTH_PROVIDERS.find((p) => p.id === cleanProvider);
    if (!providerMeta) {
      throw httpError(`Unsupported OAuth provider: ${cleanProvider}`, 400, 'INVALID_PROVIDER');
    }
    if (cleanProvider !== 'google' || !providerMeta.implemented) {
      throw httpError(
        `${providerMeta.name} OAuth is not implemented yet. Please use Email & Password.`,
        501,
        'OAUTH_NOT_IMPLEMENTED',
      );
    }
    if (!redirectUri || !returnOrigin) {
      throw httpError('Missing OAuth redirect configuration.', 400, 'OAUTH_CONFIG_INVALID');
    }
    const { clientId } = requireGoogleOAuthConfig();
    const ts = nowSec();
    cleanupOAuthEphemeral(ts);

    const state = crypto.randomBytes(32).toString('hex');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    sqlite
      .prepare(
        `INSERT INTO studio_oauth_states
         (state_hash, provider, code_verifier, redirect_uri, return_origin, remember_me, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pqHashHex(state),
        cleanProvider,
        codeVerifier,
        String(redirectUri),
        String(returnOrigin),
        rememberMe === false ? 0 : 1,
        ts,
        ts + OAUTH_STATE_TTL_SEC,
      );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: String(redirectUri),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
      include_granted_scopes: 'true',
    });
    return {
      ok: true,
      provider: cleanProvider,
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    };
  }

  function oauthWithReturn(err, returnOrigin) {
    if (returnOrigin && err && typeof err === 'object') err.returnOrigin = returnOrigin;
    return err;
  }

  async function fetchGoogleUserProfile({ code, redirectUri, codeVerifier }) {
    const { clientId, clientSecret } = requireGoogleOAuthConfig();
    if (typeof oauthFetch !== 'function') {
      throw httpError('OAuth network client is unavailable.', 500, 'OAUTH_RUNTIME_UNAVAILABLE');
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 15_000) : null;
    try {
      const tokenRes = await oauthFetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          code: String(code),
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: String(redirectUri),
          grant_type: 'authorization_code',
          code_verifier: String(codeVerifier),
        }).toString(),
        signal: controller?.signal,
      });
      const tokenJson = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw httpError(
          'Google sign-in could not be completed. Please try again.',
          502,
          'OAUTH_EXCHANGE_FAILED',
        );
      }

      const profileRes = await oauthFetch('https://openidconnect.googleapis.com/v1/userinfo', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: 'application/json',
        },
        signal: controller?.signal,
      });
      const profile = await profileRes.json().catch(() => ({}));
      if (!profileRes.ok || !profile.sub || !profile.email) {
        throw httpError('Unable to read your Google profile.', 502, 'OAUTH_PROFILE_FAILED');
      }
      if (!(profile.email_verified === true || profile.email_verified === 'true')) {
        throw httpError('Your Google email address is not verified.', 403, 'OAUTH_EMAIL_UNVERIFIED');
      }
      const displayName =
        String(profile.name || '').trim() ||
        [profile.given_name, profile.family_name].filter(Boolean).join(' ').trim() ||
        String(profile.email).split('@')[0];
      return {
        subject: String(profile.sub),
        email: String(profile.email).trim().toLowerCase(),
        fullName: displayName,
        avatarUrl: String(profile.picture || ''),
      };
    } catch (err) {
      if (err && err.status) throw err;
      throw httpError(
        'Google sign-in is temporarily unavailable. Please try again.',
        502,
        'OAUTH_UNAVAILABLE',
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function completeOAuthCallback({ provider = 'google', code = '', state = '', error = '', ip = '' }) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    const providerMeta = OAUTH_PROVIDERS.find((p) => p.id === cleanProvider);
    if (!providerMeta || !providerMeta.implemented) {
      throw httpError(`Unsupported OAuth provider: ${cleanProvider}`, 400, 'INVALID_PROVIDER');
    }
    const ts = nowSec();
    cleanupOAuthEphemeral(ts);
    const stateHash = pqHashHex(String(state || ''));
    const rec = plain(sqlite.prepare('SELECT * FROM studio_oauth_states WHERE state_hash = ?').get(stateHash));
    const returnOrigin = rec?.return_origin || '';
    if (!rec || rec.provider !== cleanProvider) {
      throw oauthWithReturn(httpError('OAuth state is invalid or expired.', 400, 'OAUTH_STATE_INVALID'), returnOrigin);
    }
    if (rec.used_at !== null && rec.used_at !== undefined) {
      throw oauthWithReturn(httpError('OAuth state has already been used.', 400, 'OAUTH_STATE_INVALID'), returnOrigin);
    }
    if (Number(rec.expires_at) < ts) {
      throw oauthWithReturn(httpError('OAuth state is invalid or expired.', 400, 'OAUTH_STATE_EXPIRED'), returnOrigin);
    }
    const consumed = sqlite
      .prepare('UPDATE studio_oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL')
      .run(ts, stateHash);
    if (Number(consumed?.changes || 0) !== 1) {
      throw oauthWithReturn(httpError('OAuth state has already been used.', 400, 'OAUTH_STATE_INVALID'), returnOrigin);
    }
    if (error) {
      throw oauthWithReturn(
        httpError(
          error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed.',
          400,
          error === 'access_denied' ? 'OAUTH_CANCELLED' : 'OAUTH_FAILED',
        ),
        returnOrigin,
      );
    }
    if (!code) {
      throw oauthWithReturn(httpError('Missing OAuth authorization code.', 400, 'OAUTH_FAILED'), returnOrigin);
    }

    let profile;
    try {
      profile = await fetchGoogleUserProfile({
        code,
        redirectUri: rec.redirect_uri,
        codeVerifier: rec.code_verifier,
      });
    } catch (err) {
      throw oauthWithReturn(err, returnOrigin);
    }

    let resolved;
    try {
      resolved = resolveOAuthIdentity({
        provider: cleanProvider,
        email: profile.email,
        fullName: profile.fullName,
        companyName: profile.fullName,
        providerSubject: profile.subject,
        avatarUrl: profile.avatarUrl,
        verifiedOAuth: true,
      });
    } catch (err) {
      throw oauthWithReturn(err, returnOrigin);
    }

    const handoffCode = crypto.randomBytes(32).toString('hex');
    const handoffTs = nowSec();
    sqlite
      .prepare(
        `INSERT INTO studio_oauth_handoffs
         (code_hash, provider, user_id, org_id, remember_me, is_new_account, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pqHashHex(handoffCode),
        cleanProvider,
        resolved.userId,
        resolved.orgId,
        rec.remember_me ? 1 : 0,
        resolved.isNewAccount ? 1 : 0,
        handoffTs,
        handoffTs + OAUTH_HANDOFF_TTL_SEC,
      );
    logSecurityEvent(
      db,
      'STUDIO_OAUTH_VERIFIED',
      resolved.cleanEmail,
      ip,
      `${providerMeta.name} ${resolved.isNewAccount ? 'signup' : 'login'}`,
    );
    return {
      ok: true,
      provider: cleanProvider,
      handoffCode,
      returnOrigin,
      isNewAccount: resolved.isNewAccount,
    };
  }

  function exchangeOAuthCode({ code, ip = '' }) {
    const cleanCode = String(code || '').trim();
    if (!cleanCode || cleanCode.length < 20) {
      throw httpError('OAuth sign-in code is invalid or expired.', 400, 'OAUTH_CODE_INVALID');
    }
    const ts = nowSec();
    cleanupOAuthEphemeral(ts);
    const codeHash = pqHashHex(cleanCode);
    const rec = plain(sqlite.prepare('SELECT * FROM studio_oauth_handoffs WHERE code_hash = ?').get(codeHash));
    if (!rec || (rec.used_at !== null && rec.used_at !== undefined) || Number(rec.expires_at) < ts) {
      throw httpError('OAuth sign-in code is invalid or expired.', 400, 'OAUTH_CODE_INVALID');
    }
    const consumed = sqlite
      .prepare('UPDATE studio_oauth_handoffs SET used_at = ? WHERE code_hash = ? AND used_at IS NULL')
      .run(ts, codeHash);
    if (Number(consumed?.changes || 0) !== 1) {
      throw httpError('OAuth sign-in code has already been used.', 400, 'OAUTH_CODE_INVALID');
    }
    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(rec.user_id));
    if (!userRow || userRow.status !== 'ACTIVE') {
      throw httpError('This user account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
    }
    const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(rec.org_id));
    if (!orgRow || orgRow.status !== 'ACTIVE') {
      throw httpError('This organization account is suspended.', 403, 'ORG_SUSPENDED');
    }
    const rememberMe = Boolean(rec.remember_me);
    const token = createSessionRow(userRow.id, orgRow.id, rememberMe);
    sqlite.prepare('UPDATE studio_users SET last_login_at = ? WHERE id = ?').run(ts, userRow.id);
    const refreshedUser = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userRow.id));
    logSecurityEvent(db, 'STUDIO_LOGIN_SUCCESS', refreshedUser.email, ip, 'Google OAuth');
    return {
      ok: true,
      token,
      expiresAt: getSessionExpiresAt(token),
      user: formatUser(refreshedUser),
      org: formatOrg(orgRow),
      entitlements: computeEntitlements(orgRow.id),
      provider: rec.provider,
      isNewAccount: Boolean(rec.is_new_account),
      rememberMe,
    };
  }

  function issueResetCodeForUser(userRow, ip = '') {
    const code = String(crypto.randomInt(100000, 1000000));
    const ts = nowSec();
    const expiresAt = ts + 15 * 60;
    tx(() => {
      sqlite.prepare('UPDATE studio_password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(ts, userRow.id);
      sqlite
        .prepare(
          `INSERT INTO studio_password_resets (id, user_id, email, code_hash, attempts, expires_at, created_at)
           VALUES (?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(`RST-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, userRow.id, userRow.email, pqHashHex(code), expiresAt, ts);
    });
    logSecurityEvent(db, 'PASSWORD_RESET_ISSUED', userRow.email, ip, '6-digit OTP issued (15m TTL)');
    return { code, expiresAt };
  }

  function requestPasswordReset({ email, ip = '' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const genericMsg = 'หากอีเมลนี้อยู่ในระบบ รหัสยืนยัน 6 หลักจะถูกส่งให้ภายใน 1 นาที';
    if (!isValidEmail(cleanEmail)) {
      return { ok: true, message: genericMsg };
    }
    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE email = ? AND status = ?').get(cleanEmail, 'ACTIVE'));
    if (!userRow) {
      logSecurityEvent(db, 'PASSWORD_RESET_MISS', cleanEmail, ip, 'Email not found');
      return { ok: true, message: genericMsg };
    }
    const { code, expiresAt } = issueResetCodeForUser(userRow, ip);
    const out = { ok: true, message: genericMsg, expiresAt };
    if (process.env.NODE_ENV !== 'production') {
      out.devPreviewCode = code;
    }
    return out;
  }

  function adminIssueResetCode(userId, actor = 'admin', ip = '') {
    const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userId));
    if (!userRow) throw httpError('User not found', 404, 'USER_NOT_FOUND');
    const { code, expiresAt } = issueResetCodeForUser(userRow, ip);
    logSecurityEvent(db, 'ADMIN_PASSWORD_RESET_ISSUED', actor, ip, `Target user ${userRow.email}`);
    return { ok: true, email: userRow.email, resetCode: code, expiresAt };
  }

  function resetPassword({ email, code, newPassword, ip = '' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    validateStrongPassword(newPassword);

    if (!/^\d{6}$/.test(cleanCode)) {
      throw httpError('Reset code must be 6 digits.', 400, 'INVALID_CODE');
    }

    const ts = nowSec();
    const rec = plain(
      sqlite
        .prepare(
          `SELECT * FROM studio_password_resets
           WHERE email = ? AND used_at IS NULL
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(cleanEmail),
    );
    if (!rec || Number(rec.expires_at) < ts) {
      throw httpError('Reset code is invalid or expired.', 400, 'CODE_EXPIRED');
    }
    if (Number(rec.attempts) >= 5) {
      sqlite.prepare('UPDATE studio_password_resets SET used_at = ? WHERE id = ?').run(ts, rec.id);
      throw httpError('Too many invalid attempts. Please request a new reset code.', 429, 'CODE_LOCKED');
    }

    const ok = safeEqualHex(pqHashHex(cleanCode), rec.code_hash);
    if (!ok) {
      sqlite.prepare('UPDATE studio_password_resets SET attempts = attempts + 1 WHERE id = ?').run(rec.id);
      logSecurityEvent(db, 'PASSWORD_RESET_FAIL', cleanEmail, ip, `Attempt ${Number(rec.attempts) + 1}`);
      throw httpError('Invalid reset code.', 400, 'INVALID_CODE');
    }

    tx(() => {
      sqlite.prepare('UPDATE studio_users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), rec.user_id);
      sqlite.prepare('UPDATE studio_password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(ts, rec.user_id);
      // Revoke ALL active sessions for this user immediately
      sqlite.prepare('DELETE FROM studio_sessions WHERE user_id = ?').run(rec.user_id);
    });
    logSecurityEvent(db, 'PASSWORD_RESET_SUCCESS', cleanEmail, ip, 'Password changed & all sessions revoked');
    return { ok: true, message: 'Password updated. Please sign in with your new password.' };
  }

  function resolveOAuthIdentity({
    provider,
    email,
    fullName,
    companyName,
    providerSubject,
    avatarUrl = '',
    verifiedOAuth = false,
  }) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    const provMeta = OAUTH_PROVIDERS.find((p) => p.id === cleanProvider);
    if (!provMeta) {
      throw httpError(`Unsupported OAuth provider: ${cleanProvider}`, 400, 'INVALID_PROVIDER');
    }
    const providerConfigured = oauthProviderConfigured(provMeta);
    if (!verifiedOAuth) {
      if (providerConfigured) {
        throw httpError(
          `${provMeta.name} OAuth requires server-side verification. Please continue with ${provMeta.name}.`,
          403,
          'OAUTH_VERIFICATION_REQUIRED',
        );
      }
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_OAUTH !== '1') {
        throw httpError(
          `${provMeta.name} OAuth 2.0 is not configured on this server yet. Please sign in with Email & Password.`,
          501,
          'OAUTH_NOT_CONFIGURED',
        );
      }
    }
    if (verifiedOAuth && !String(providerSubject || '').trim()) {
      throw httpError('OAuth provider subject is required.', 400, 'OAUTH_SUBJECT_MISSING');
    }

    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      throw httpError('Please enter a valid email address for social sign-in.', 400, 'INVALID_EMAIL');
    }
    const cleanName = String(fullName || '').trim() || cleanEmail.split('@')[0];
    const cleanCompany = String(companyName || '').trim() || cleanName;
    const subject = String(providerSubject || `${cleanProvider}:${cleanEmail}`).trim();
    const ts = nowSec();

    let isNewAccount = false;
    let userId = '';
    let orgId = '';

    tx(() => {
      const existingIdent = plain(
        sqlite
          .prepare('SELECT * FROM studio_oauth_identities WHERE provider = ? AND provider_subject = ?')
          .get(cleanProvider, subject),
      );

      if (existingIdent) {
        const userRow = plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(existingIdent.user_id));
        if (!userRow || userRow.status !== 'ACTIVE') {
          throw httpError('This user account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
        }
        const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(userRow.org_id));
        if (!orgRow || orgRow.status !== 'ACTIVE') {
          throw httpError('This organization account is suspended.', 403, 'ORG_SUSPENDED');
        }
        userId = userRow.id;
        orgId = orgRow.id;
        sqlite.prepare('UPDATE studio_users SET last_login_at = ? WHERE id = ?').run(ts, userId);
        return;
      }

      const existingUserByEmail = plain(
        sqlite.prepare('SELECT * FROM studio_users WHERE email = ?').get(cleanEmail),
      );

      if (existingUserByEmail) {
        if (existingUserByEmail.status !== 'ACTIVE') {
          throw httpError('This user account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
        }
        // Prevent unverified/local-dev OAuth from taking over an existing password-only account
        const existingOAuthCount = sqlite
          .prepare('SELECT COUNT(*) AS cnt FROM studio_oauth_identities WHERE user_id = ?')
          .get(existingUserByEmail.id);
        if (!verifiedOAuth && Number(existingOAuthCount?.cnt || 0) === 0) {
          throw httpError(
            'This email is registered with a password. Please sign in with Email & Password.',
            403,
            'OAUTH_VERIFICATION_REQUIRED',
          );
        }
        const orgRow = plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(existingUserByEmail.org_id));
        if (!orgRow || orgRow.status !== 'ACTIVE') {
          throw httpError('This organization account is suspended.', 403, 'ORG_SUSPENDED');
        }
        userId = existingUserByEmail.id;
        orgId = orgRow.id;
        sqlite
          .prepare(
            `INSERT OR IGNORE INTO studio_oauth_identities (id, provider, provider_subject, user_id, email, display_name, avatar_url, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(`OA-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, cleanProvider, subject, userId, cleanEmail, cleanName, String(avatarUrl || ''), ts);
        sqlite.prepare('UPDATE studio_users SET last_login_at = ? WHERE id = ?').run(ts, userId);
        return;
      }

      // Create brand new 1:1 Organization + Owner User + linked ERP customer on FREE plan
      isNewAccount = true;
      const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
      const customerId = `CUST-ST-${suffix}`;
      orgId = `ORG-${suffix}`;
      userId = `USR-${suffix}`;

      const createdCust = engine.upsertCustomer({
        id: customerId,
        name: cleanCompany,
        email: cleanEmail,
        zone: 'BKK-Central',
        creditLimit: 50000,
        termsDays: 30,
        tier: 'STANDARD',
      });
      const resolvedCustomerId = createdCust?.customerId || customerId.toLowerCase();

      sqlite
        .prepare(
          `INSERT INTO studio_orgs (id, name, customer_id, plan_code, status, created_at, updated_at)
           VALUES (?, ?, ?, 'FREE', 'ACTIVE', ?, ?)`,
        )
        .run(orgId, cleanCompany, resolvedCustomerId, ts, ts);

      // Random unguessable password hash since this account signs in via OAuth
      const randomSecret = crypto.randomBytes(24).toString('hex');
      sqlite
        .prepare(
          `INSERT INTO studio_users (id, org_id, email, password_hash, full_name, role, status, last_login_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'owner', 'ACTIVE', ?, ?)`,
        )
        .run(userId, orgId, cleanEmail, hashPassword(randomSecret), cleanName, ts, ts);

      sqlite
        .prepare(
          `INSERT INTO studio_oauth_identities (id, provider, provider_subject, user_id, email, display_name, avatar_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(`OA-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, cleanProvider, subject, userId, cleanEmail, cleanName, String(avatarUrl || ''), ts);
    });

    const user = formatUser(plain(sqlite.prepare('SELECT * FROM studio_users WHERE id = ?').get(userId)));
    const org = formatOrg(plain(sqlite.prepare('SELECT * FROM studio_orgs WHERE id = ?').get(orgId)));
    const entitlements = computeEntitlements(orgId);
    return {
      provider: cleanProvider,
      userId,
      orgId,
      cleanEmail,
      isNewAccount,
      user,
      org,
      entitlements,
    };
  }

  function oauthLoginOrRegister({
    provider,
    email,
    fullName,
    companyName,
    providerSubject,
    avatarUrl = '',
    verifiedOAuth = false,
    rememberMe = true,
  }) {
    const resolved = resolveOAuthIdentity({
      provider,
      email,
      fullName,
      companyName,
      providerSubject,
      avatarUrl,
      verifiedOAuth,
    });
    const token = createSessionRow(resolved.userId, resolved.orgId, rememberMe !== false);
    return {
      ok: true,
      token,
      expiresAt: getSessionExpiresAt(token),
      user: resolved.user,
      org: resolved.org,
      entitlements: resolved.entitlements,
      provider: resolved.provider,
      isNewAccount: resolved.isNewAccount,
      rememberMe: rememberMe !== false,
    };
  }

  return {
    register,
    login,
    restoreAccount,
    updateProfile,
    changePassword,
    cancelMembership,
    purgeExpiredDeletedAccounts,
    authenticate,
    authenticateDetailed,
    logout,
    listPlans,
    listLabels,
    upsertLabel,
    deleteLabel,
    requestUpgrade,
    computeEntitlements,
    getAdminOverview,
    upsertPlan,
    updateOrgSubscription,
    updateUserStatus,
    getOAuthProviders,
    startOAuth,
    completeOAuthCallback,
    exchangeOAuthCode,
    oauthLoginOrRegister,
    requestPasswordReset,
    resetPassword,
    adminIssueResetCode,
    verifyEntitlementSignature,
    getCryptoProfile,
    FEATURE_KEYS,
  };
}
