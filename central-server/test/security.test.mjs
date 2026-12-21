import test from 'node:test';
import assert from 'node:assert/strict';
import { openErpDatabase } from '../db.mjs';
import { createErpEngine } from '../erp-engine.mjs';
import { createStudioAuthService } from '../studio-auth.mjs';
import {
  createAdminAuth,
  createLoginGuard,
  createRateLimiter,
  pqHashHex,
} from '../security.mjs';

test('Security PQC: SHA3-512 hashed 512-bit sessions, ML-DSA-65 signed entitlements, strong password & OTP reset', () => {
  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  const studio = createStudioAuthService(db, engine, { seed: true });

  const profile = studio.getCryptoProfile();
  assert.equal(profile.hash, 'SHA3-512 (FIPS 202)');
  assert.equal(profile.tokenBits, 512);
  assert.match(profile.signature, /ML-DSA-65|HMAC-SHA3-512/);

  // Weak passwords rejected
  assert.throws(
    () =>
      studio.register({
        fullName: 'Weak User',
        companyName: 'Weak Co',
        email: 'weak@example.com',
        password: '123456',
      }),
    (err) => err.status === 400 && err.code === 'WEAK_PASSWORD',
  );
  assert.throws(
    () =>
      studio.register({
        fullName: 'NoDigit',
        companyName: 'NoDigit Co',
        email: 'nodigit@example.com',
        password: 'abcdefgh',
      }),
    (err) => err.status === 400 && err.code === 'WEAK_PASSWORD',
  );

  // Strong password succeeds
  const reg = studio.register({
    fullName: 'Secure Owner',
    companyName: 'Secure Print Co',
    email: 'secure@example.com',
    password: 'StrongPass99',
  });
  assert.equal(reg.token.length, 128); // 512-bit raw token (64 bytes hex)

  // Session token stored as SHA3-512 hash (128 hex chars), NEVER plaintext
  const storedSess = db.sqlite
    .prepare('SELECT token FROM studio_sessions WHERE user_id = ?')
    .get(reg.user.id);
  assert.notEqual(storedSess.token, reg.token);
  assert.equal(storedSess.token, pqHashHex(reg.token));
  assert.equal(storedSess.token.length, 128);

  // Password hash uses hardened scrypt32k format with 256-bit salt
  const storedUser = db.sqlite
    .prepare('SELECT password_hash FROM studio_users WHERE id = ?')
    .get(reg.user.id);
  assert.match(storedUser.password_hash, /^scrypt32k:[0-9a-f]{64}:[0-9a-f]{128}$/);

  // Entitlements signed with Post-Quantum signature (ML-DSA-65 or HMAC-SHA3-512)
  assert.equal(studio.verifyEntitlementSignature(reg.entitlements), true);
  assert.equal(
    studio.verifyEntitlementSignature({ ...reg.entitlements, maxLabels: 9999 }),
    false,
  );

  // Unverified dev OAuth CANNOT hijack existing password-based account
  assert.throws(
    () =>
      studio.oauthLoginOrRegister({
        provider: 'google',
        email: 'secure@example.com',
        fullName: 'Attacker',
      }),
    (err) => err.status === 403 && err.code === 'OAUTH_VERIFICATION_REQUIRED',
  );

  // Forgot Password returns generic message for unknown email (no enumeration)
  const miss = studio.requestPasswordReset({ email: 'nobody@example.com', ip: '1.1.1.1' });
  assert.equal(miss.ok, true);
  assert.equal(miss.devPreviewCode, undefined);

  // Forgot Password issues 6-digit OTP stored as SHA3-512 hash
  const hit = studio.requestPasswordReset({ email: 'secure@example.com', ip: '1.1.1.1' });
  assert.equal(hit.ok, true);
  assert.match(hit.devPreviewCode, /^\d{6}$/);
  const storedReset = db.sqlite
    .prepare('SELECT code_hash FROM studio_password_resets WHERE email = ?')
    .get('secure@example.com');
  assert.notEqual(storedReset.code_hash, hit.devPreviewCode);
  assert.equal(storedReset.code_hash, pqHashHex(hit.devPreviewCode));
  assert.equal(storedReset.code_hash.length, 128);

  // Wrong OTP rejected
  assert.throws(
    () =>
      studio.resetPassword({
        email: 'secure@example.com',
        code: '000000',
        newPassword: 'NewPass2026',
      }),
    (err) => err.status === 400 && err.code === 'INVALID_CODE',
  );

  // Correct OTP resets password & revokes ALL old sessions
  const rst = studio.resetPassword({
    email: 'secure@example.com',
    code: hit.devPreviewCode,
    newPassword: 'NewPass2026',
  });
  assert.equal(rst.ok, true);
  assert.equal(studio.authenticate(`Bearer ${reg.token}`), null);

  // Old password fails, new password works
  assert.throws(
    () => studio.login({ email: 'secure@example.com', password: 'StrongPass99' }),
    (err) => err.status === 401,
  );
  const relogin = studio.login({ email: 'secure@example.com', password: 'NewPass2026' });
  assert.equal(relogin.token.length, 128);

  // OTP cannot be reused
  assert.throws(
    () =>
      studio.resetPassword({
        email: 'secure@example.com',
        code: hit.devPreviewCode,
        newPassword: 'AnotherPass1',
      }),
    (err) => err.status === 400,
  );
});

test('Security: rate limiter, brute-force lockout & Admin session auth', () => {
  const db = openErpDatabase(':memory:');
  const limiter = createRateLimiter({ max: 3, windowMs: 60_000 });
  assert.equal(limiter('ip1').allowed, true);
  assert.equal(limiter('ip1').allowed, true);
  assert.equal(limiter('ip1').allowed, true);
  assert.equal(limiter('ip1').allowed, false);

  const guard = createLoginGuard({ maxFailures: 5, lockMs: 60_000 });
  for (let i = 0; i < 4; i++) {
    guard.recordFailure('victim@example.com');
    assert.equal(guard.isLocked('victim@example.com').locked, false);
  }
  guard.recordFailure('victim@example.com');
  assert.equal(guard.isLocked('victim@example.com').locked, true);
  guard.recordSuccess('victim@example.com');
  assert.equal(guard.isLocked('victim@example.com').locked, false);

  // Admin auth (512-bit session token)
  const adm = createAdminAuth(db);
  assert.equal(adm.verifyCredentials(adm.adminEmail, 'wrong-password'), false);
  assert.equal(adm.verifyCredentials(adm.adminEmail, process.env.ERP_ADMIN_PASSWORD || 'Admin@activeLABEL2026'), true);
  const sess = adm.createSession('127.0.0.1');
  assert.equal(sess.token.length, 128);
  const reqValid = { headers: { authorization: `Bearer ${sess.token}` } };
  const reqInvalid = { headers: { authorization: 'Bearer bogus' } };
  assert.equal(adm.authenticate(reqValid)?.adminEmail, adm.adminEmail);
  assert.equal(adm.authenticate(reqInvalid), null);
});
