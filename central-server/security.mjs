import crypto from 'node:crypto';

/**
 * Quantum-resistant 512-bit hash (NIST FIPS 202 SHA3-512 Keccak sponge).
 * Provides 256-bit post-quantum preimage resistance against Grover's algorithm
 * and immunity to length-extension attacks.
 */
export function pqHashHex(value) {
  return crypto.createHash('sha3-512').update(String(value)).digest('hex');
}

const PQ_SCRYPT_OPTS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/**
 * Post-Quantum digital signature helper using NIST FIPS 204 ML-DSA-65 (CRYSTALS-Dilithium)
 * when supported by the runtime OpenSSL, with automatic fallback to keyed HMAC-SHA3-512.
 */
export function createPqSigner() {
  function canonicalize(obj) {
    return JSON.stringify(obj, Object.keys(obj).sort());
  }

  try {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ml-dsa-65');
    return {
      alg: 'ML-DSA-65 (FIPS 204)',
      signPayload(obj) {
        const msg = Buffer.from(canonicalize(obj), 'utf8');
        return crypto.sign(null, msg, privateKey).toString('base64');
      },
      verifyPayload(obj, sigBase64) {
        try {
          const msg = Buffer.from(canonicalize(obj), 'utf8');
          const sig = Buffer.from(String(sigBase64 || ''), 'base64');
          return crypto.verify(null, msg, publicKey, sig);
        } catch {
          return false;
        }
      },
    };
  } catch {
    const macKey = crypto.randomBytes(64);
    return {
      alg: 'HMAC-SHA3-512',
      signPayload(obj) {
        return crypto.createHmac('sha3-512', macKey).update(canonicalize(obj)).digest('base64');
      },
      verifyPayload(obj, sigBase64) {
        try {
          const expected = crypto.createHmac('sha3-512', macKey).update(canonicalize(obj)).digest();
          const got = Buffer.from(String(sigBase64 || ''), 'base64');
          if (expected.length !== got.length) return false;
          return crypto.timingSafeEqual(expected, got);
        } catch {
          return false;
        }
      },
    };
  }
}

export function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'hex');
  const bufB = Buffer.from(String(b || ''), 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getClientIp(req) {
  if (process.env.RAILWAY_ENVIRONMENT && req?.headers?.['x-forwarded-for']) {
    const first = String(req.headers['x-forwarded-for']).split(',')[0].trim();
    if (first) return first;
  }
  return String(req?.socket?.remoteAddress || 'unknown');
}

export function isHttpsRequest(req) {
  return Boolean(
    process.env.RAILWAY_ENVIRONMENT ||
      String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase().includes('https'),
  );
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

/* ============ STRICT CORS ALLOWLIST ============ */
const STATIC_ALLOWED_ORIGINS = new Set([
  'http://127.0.0.1:4174',
  'http://localhost:4174',
  'http://127.0.0.1:4180',
  'http://localhost:4180',
  'http://localhost:5173',
  'https://activelabel-production.up.railway.app',
]);

function getAllowedOriginsSet() {
  const set = new Set(STATIC_ALLOWED_ORIGINS);
  const extra = String(process.env.ALLOWED_ORIGINS || '').split(',');
  for (const item of extra) {
    const clean = item.trim().replace(/\/+$/, '');
    if (clean) set.add(clean);
  }
  return set;
}

export function getCorsHeaders(req) {
  const origin = String(req?.headers?.origin || '').trim().replace(/\/+$/, '');
  const host = String(req?.headers?.host || '').trim();
  const allowedSet = getAllowedOriginsSet();

  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };

  if (
    origin &&
    (allowedSet.has(origin) ||
      (host && (origin === `https://${host}` || origin === `http://${host}`)))
  ) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

/* ============ HTTP SECURITY HEADERS ============ */
export function getSecurityHeaders(req) {
  const https = isHttpsRequest(req);
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self' http://127.0.0.1:4180 http://127.0.0.1:28172 https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  };
  if (https) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

/* ============ SLIDING-WINDOW RATE LIMITER ============ */
export function createRateLimiter({ max, windowMs }) {
  const hits = new Map();

  function prune(now) {
    if (hits.size < 2000) return;
    for (const [key, arr] of hits.entries()) {
      const kept = arr.filter((t) => now - t < windowMs);
      if (kept.length === 0) hits.delete(key);
      else hits.set(key, kept);
    }
  }

  return function check(key) {
    const now = Date.now();
    prune(now);
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      const oldest = arr[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      hits.set(key, arr);
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    arr.push(now);
    hits.set(key, arr);
    return { allowed: true, remaining: Math.max(0, max - arr.length), retryAfterSec: 0 };
  };
}

/* ============ PER-ACCOUNT BRUTE-FORCE LOCKOUT ============ */
export function createLoginGuard({ maxFailures = 5, lockMs = 15 * 60 * 1000 } = {}) {
  const records = new Map();

  function keyOf(email) {
    return String(email || '').trim().toLowerCase();
  }

  function isLocked(email) {
    const rec = records.get(keyOf(email));
    if (!rec) return { locked: false, retryAfterSec: 0 };
    const now = Date.now();
    if (rec.lockedUntil && now < rec.lockedUntil) {
      return {
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)),
      };
    }
    if (rec.lockedUntil && now >= rec.lockedUntil) {
      records.delete(keyOf(email));
    }
    return { locked: false, retryAfterSec: 0 };
  }

  function recordFailure(email) {
    const k = keyOf(email);
    if (!k) return;
    const now = Date.now();
    const rec = records.get(k) || { count: 0, lockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= maxFailures) {
      rec.lockedUntil = now + lockMs;
    }
    records.set(k, rec);
  }

  function recordSuccess(email) {
    records.delete(keyOf(email));
  }

  return { isLocked, recordFailure, recordSuccess };
}

/* ============ SECURITY AUDIT LOGGING ============ */
export function logSecurityEvent(db, eventType, actor = '', ip = '', detail = '') {
  try {
    const id = `SEC-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const ts = Math.floor(Date.now() / 1000);
    db.sqlite
      .prepare(
        'INSERT INTO security_audit_logs (id, event_type, actor, ip, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, String(eventType), String(actor || '').slice(0, 120), String(ip || '').slice(0, 64), String(detail || '').slice(0, 400), ts);
  } catch {
    // never crash request path on audit log failure
  }
}

/* ============ ERP ADMIN SESSION AUTH ============ */
const ADMIN_COOKIE_NAME = 'al_admin_sid';
const ADMIN_SESSION_TTL_SEC = 12 * 3600;

export function createAdminAuth(db) {
  const adminEmail = String(process.env.ERP_ADMIN_EMAIL || 'admin@activelabel.co.th').trim().toLowerCase();
  const configuredPass = process.env.ERP_ADMIN_PASSWORD;
  const adminPassword = configuredPass && configuredPass.length > 0 ? configuredPass : 'Admin@activeLABEL2026';

  if (process.env.NODE_ENV === 'production' && !configuredPass) {
    console.warn('[SECURITY WARNING] ERP_ADMIN_PASSWORD is not set in production! Using temporary default — set ERP_ADMIN_PASSWORD immediately.');
  }

  // Hash once in memory with 256-bit random salt and hardened scrypt (512-bit output)
  const salt = crypto.randomBytes(32).toString('hex');
  const expectedHash = crypto.scryptSync(adminPassword, salt, 64, PQ_SCRYPT_OPTS);

  function verifyCredentials(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const derived = crypto.scryptSync(String(password || ''), salt, 64, PQ_SCRYPT_OPTS);
    const passOk = derived.length === expectedHash.length && crypto.timingSafeEqual(derived, expectedHash);
    const emailOk = cleanEmail === adminEmail;
    return emailOk && passOk;
  }

  function createSession(ip = '') {
    const rawToken = crypto.randomBytes(64).toString('hex'); // 512-bit entropy
    const tokenHash = pqHashHex(rawToken);
    const ts = Math.floor(Date.now() / 1000);
    db.sqlite
      .prepare('INSERT INTO admin_sessions (token_hash, admin_email, ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(tokenHash, adminEmail, String(ip || ''), ts + ADMIN_SESSION_TTL_SEC, ts);
    return { token: rawToken, adminEmail, expiresAt: ts + ADMIN_SESSION_TTL_SEC };
  }

  function extractToken(req) {
    const authHeader = String(req?.headers?.authorization || '');
    const m = authHeader.match(/^Bearer\s+(.+)$/i);
    if (m && m[1].trim()) return m[1].trim();
    const cookies = parseCookies(req?.headers?.cookie);
    if (cookies[ADMIN_COOKIE_NAME]) return cookies[ADMIN_COOKIE_NAME];
    return '';
  }

  function authenticate(req) {
    const rawToken = extractToken(req);
    if (!rawToken) return null;
    const tokenHash = pqHashHex(rawToken);
    const row = db.plain(
      db.sqlite.prepare('SELECT * FROM admin_sessions WHERE token_hash = ?').get(tokenHash),
    );
    if (!row) return null;
    const ts = Math.floor(Date.now() / 1000);
    if (Number(row.expires_at) < ts) {
      db.sqlite.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return { adminEmail: row.admin_email, tokenHash, rawToken };
  }

  function logout(req) {
    const rawToken = extractToken(req);
    if (rawToken) {
      db.sqlite.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(pqHashHex(rawToken));
    }
  }

  function buildSetCookie(req, token) {
    const parts = [
      `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'HttpOnly',
      'SameSite=Strict',
      'Path=/',
      `Max-Age=${ADMIN_SESSION_TTL_SEC}`,
    ];
    if (isHttpsRequest(req)) parts.push('Secure');
    return parts.join('; ');
  }

  function buildClearCookie(req) {
    const parts = [
      `${ADMIN_COOKIE_NAME}=`,
      'HttpOnly',
      'SameSite=Strict',
      'Path=/',
      'Max-Age=0',
    ];
    if (isHttpsRequest(req)) parts.push('Secure');
    return parts.join('; ');
  }

  return {
    adminEmail,
    verifyCredentials,
    createSession,
    authenticate,
    logout,
    buildSetCookie,
    buildClearCookie,
  };
}
