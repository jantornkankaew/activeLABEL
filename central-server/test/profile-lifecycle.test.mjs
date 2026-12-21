import test from 'node:test';
import assert from 'node:assert/strict';
import { openErpDatabase } from '../db.mjs';
import { createErpEngine } from '../erp-engine.mjs';
import { createStudioAuthService } from '../studio-auth.mjs';

function setup() {
  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  const studio = createStudioAuthService(db, engine, { seed: false });
  return { db, engine, studio };
}

test('profile update syncs name/phone and updates ERP customer name', () => {
  const { db, studio } = setup();
  const reg = studio.register({
    email: 'owner@thaiherb.co.th',
    password: 'Password123',
    fullName: 'Somchai Original',
    companyName: 'ThaiHerb Old Co.',
  });

  const auth = studio.authenticate(`Bearer ${reg.token}`);
  assert.ok(auth);

  const updated = studio.updateProfile(auth, {
    fullName: 'Somchai Updated',
    companyName: 'ThaiHerb New Group Co., Ltd.',
    phone: '081-234-5678',
  });

  assert.equal(updated.user.fullName, 'Somchai Updated');
  assert.equal(updated.user.phone, '081-234-5678');
  assert.equal(updated.org.name, 'ThaiHerb New Group Co., Ltd.');

  const cust = db.sqlite.prepare('SELECT name FROM customers WHERE id = ?').get(reg.org.customerId);
  assert.equal(cust.name, 'ThaiHerb New Group Co., Ltd.');
});

test('changePassword keeps current session and revokes all other sessions', () => {
  const { studio } = setup();
  const reg = studio.register({
    email: 'sec@example.com',
    password: 'Password123',
    fullName: 'Sec User',
    companyName: 'Sec Co',
  });
  const otherLogin = studio.login({ email: 'sec@example.com', password: 'Password123' });

  assert.ok(studio.authenticate(`Bearer ${reg.token}`));
  assert.ok(studio.authenticate(`Bearer ${otherLogin.token}`));

  const auth1 = studio.authenticate(`Bearer ${reg.token}`);
  assert.throws(
    () => studio.changePassword(auth1, { currentPassword: 'WrongPassword1', newPassword: 'NewPassword99' }),
    (err) => err.code === 'INVALID_CURRENT_PASSWORD',
  );

  const res = studio.changePassword(auth1, {
    currentPassword: 'Password123',
    newPassword: 'NewPassword99',
  });
  assert.equal(res.ok, true);
  assert.equal(res.revokedOtherSessions, 1);

  assert.ok(studio.authenticate(`Bearer ${reg.token}`), 'current session must remain active');
  assert.equal(studio.authenticate(`Bearer ${otherLogin.token}`), null, 'other session must be revoked');
  assert.throws(
    () => studio.login({ email: 'sec@example.com', password: 'Password123' }),
    (err) => err.code === 'INVALID_CREDENTIALS',
  );
  assert.ok(studio.login({ email: 'sec@example.com', password: 'NewPassword99' }).token);
});

test('cancel membership backs up labels for 10 days, supports restore via login and register, and purges after 10 days while keeping ERP customer', () => {
  const { db, studio } = setup();
  const reg = studio.register({
    email: 'lifecycle@pack.co.th',
    password: 'Password123',
    fullName: 'Nicha Pack',
    companyName: 'Nicha Pack Co.',
  });
  const auth = studio.authenticate(`Bearer ${reg.token}`);

  studio.upsertLabel(auth, { id: 'lbl-1', title: 'Shipping 100x150', doc: { width: 100, height: 150 } });
  studio.upsertLabel(auth, { id: 'lbl-2', title: 'Barcode 50x25', doc: { width: 50, height: 25 } });

  // Wrong confirmation text rejected
  assert.throws(
    () => studio.cancelMembership(auth, { currentPassword: 'Password123', confirmText: 'NOPE' }),
    (err) => err.code === 'CONFIRMATION_REQUIRED',
  );
  // Wrong password rejected
  assert.throws(
    () => studio.cancelMembership(auth, { currentPassword: 'WrongPassword1', confirmText: 'DELETE' }),
    (err) => err.code === 'INVALID_CURRENT_PASSWORD',
  );

  const cancelled = studio.cancelMembership(auth, {
    currentPassword: 'Password123',
    confirmText: 'DELETE',
    reason: 'Temporary pause',
  });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.retentionDays, 10);
  assert.equal(cancelled.backedUpLabels, 2);
  assert.equal(cancelled.purgeAfter - cancelled.deletedAt, 10 * 86400);

  // Active session must be revoked immediately
  assert.equal(studio.authenticate(`Bearer ${reg.token}`), null);

  // Register detects recoverable account
  assert.throws(
    () =>
      studio.register({
        email: 'lifecycle@pack.co.th',
        password: 'NewPassword456',
        fullName: 'Nicha Returned',
        companyName: 'Nicha Pack Co.',
      }),
    (err) => err.code === 'ACCOUNT_RECOVERABLE' && err.recovery.savedLabelsCount === 2 && err.recovery.daysRemaining === 10,
  );

  // Login detects recoverable account
  assert.throws(
    () => studio.login({ email: 'lifecycle@pack.co.th', password: 'Password123' }),
    (err) => err.code === 'ACCOUNT_RECOVERABLE' && err.recovery.savedLabelsCount === 2,
  );

  // Restore via login preserves all labels
  const restoredLogin = studio.restoreAccount({ email: 'lifecycle@pack.co.th', password: 'Password123' });
  assert.equal(restoredLogin.restored, true);
  assert.equal(restoredLogin.restoredLabelsCount, 2);
  const restoredAuth = studio.authenticate(`Bearer ${restoredLogin.token}`);
  assert.equal(studio.listLabels(restoredAuth).length, 2);

  // Cancel again & restore via register({ restoreData: true })
  studio.cancelMembership(restoredAuth, { currentPassword: 'Password123', confirmText: 'lifecycle@pack.co.th' });
  const restoredReg = studio.register({
    email: 'lifecycle@pack.co.th',
    password: 'FreshPassword789',
    fullName: 'Nicha v2',
    companyName: 'Nicha Pack v2',
    phone: '089-999-8888',
    restoreData: true,
  });
  assert.equal(restoredReg.restored, true);
  assert.equal(restoredReg.restoredLabelsCount, 2);
  assert.equal(restoredReg.user.fullName, 'Nicha v2');
  assert.equal(restoredReg.user.phone, '089-999-8888');
  assert.equal(restoredReg.org.name, 'Nicha Pack v2');

  // Cancel again & purge after 11 days
  const auth2 = studio.authenticate(`Bearer ${restoredReg.token}`);
  const cancelled2 = studio.cancelMembership(auth2, { currentPassword: 'FreshPassword789', confirmText: 'DELETE' });

  // Before 10 days -> NOT purged
  const earlyPurge = studio.purgeExpiredDeletedAccounts(cancelled2.deletedAt + 5 * 86400);
  assert.equal(earlyPurge.purgedCount, 0);

  // After 11 days -> permanently purged; ERP customer stays intact
  const latePurge = studio.purgeExpiredDeletedAccounts(cancelled2.deletedAt + 11 * 86400);
  assert.equal(latePurge.purgedCount, 1);
  assert.deepEqual(latePurge.purgedOrgIds, [reg.org.id]);

  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS c FROM studio_orgs WHERE id = ?').get(reg.org.id).c, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS c FROM studio_users WHERE email = ?').get('lifecycle@pack.co.th').c, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS c FROM studio_labels WHERE org_id = ?').get(reg.org.id).c, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS c FROM customers WHERE id = ?').get(reg.org.customerId).c, 1);
});

test('register with discardBackup permanently purges old data and creates fresh account', () => {
  const { studio } = setup();
  const reg = studio.register({
    email: 'fresh@pack.co.th',
    password: 'Password123',
    fullName: 'Old Owner',
    companyName: 'Old Co',
  });
  const auth = studio.authenticate(`Bearer ${reg.token}`);
  studio.upsertLabel(auth, { id: 'old-lbl', title: 'Old Label', doc: { width: 40, height: 20 } });
  studio.cancelMembership(auth, { currentPassword: 'Password123', confirmText: 'DELETE' });

  const fresh = studio.register({
    email: 'fresh@pack.co.th',
    password: 'NewPassword123',
    fullName: 'New Owner',
    companyName: 'New Co',
    discardBackup: true,
  });
  assert.equal(fresh.restored, undefined);
  assert.notEqual(fresh.org.id, reg.org.id);
  const freshAuth = studio.authenticate(`Bearer ${fresh.token}`);
  assert.equal(studio.listLabels(freshAuth).length, 0);
});

test('rememberMe TTL (30d vs 12h), sliding renewal, and authenticateDetailed rejection codes', () => {
  const { db, studio } = setup();
  const now = Math.floor(Date.now() / 1000);

  const reg = studio.register({
    email: 'remember@pack.co.th',
    password: 'Password123',
    fullName: 'Rem User',
    companyName: 'Rem Co',
    rememberMe: true,
  });
  assert.ok(reg.expiresAt >= now + 29 * 86400, 'rememberMe=true should issue ~30d session');

  const shortLogin = studio.login({
    email: 'remember@pack.co.th',
    password: 'Password123',
    rememberMe: false,
  });
  assert.ok(shortLogin.expiresAt <= now + 13 * 3600, 'rememberMe=false should issue ~12h session');
  assert.ok(shortLogin.expiresAt >= now + 11 * 3600);

  // Missing header
  const missing = studio.authenticateDetailed('');
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 401);
  assert.equal(missing.code, 'SESSION_MISSING');

  // Unknown / revoked token
  const revoked = studio.authenticateDetailed('Bearer deadbeefdeadbeef');
  assert.equal(revoked.ok, false);
  assert.equal(revoked.status, 401);
  assert.equal(revoked.code, 'SESSION_REVOKED');

  // Sliding renewal for remembered session when remaining < 20 days
  const oldExpiry = now + 10 * 86400;
  const oldCreated = oldExpiry - 30 * 86400;
  db.sqlite
    .prepare('UPDATE studio_sessions SET created_at = ?, expires_at = ? WHERE user_id = ? AND expires_at > ?')
    .run(oldCreated, oldExpiry, reg.user.id, now + 86400);

  const renewed = studio.authenticateDetailed(`Bearer ${reg.token}`);
  assert.equal(renewed.ok, true);
  assert.ok(renewed.expiresAt >= now + 29 * 86400, 'remembered session should slide forward to ~30d');

  // Expired session
  db.sqlite
    .prepare('UPDATE studio_sessions SET expires_at = ? WHERE user_id = ? AND expires_at < ?')
    .run(now - 60, reg.user.id, now + 86400);
  const expired = studio.authenticateDetailed(`Bearer ${shortLogin.token}`);
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 401);
  assert.equal(expired.code, 'SESSION_EXPIRED');

  // Admin suspending user immediately revokes sessions
  const login2 = studio.login({ email: 'remember@pack.co.th', password: 'Password123', rememberMe: true });
  assert.equal(studio.authenticateDetailed(`Bearer ${login2.token}`).ok, true);
  studio.updateUserStatus(reg.user.id, { status: 'SUSPENDED' });
  const afterUserLock = studio.authenticateDetailed(`Bearer ${login2.token}`);
  assert.equal(afterUserLock.ok, false);
  assert.equal(afterUserLock.status, 401);
  assert.equal(afterUserLock.code, 'SESSION_REVOKED');

  // Direct PENDING_DELETE status returns 403 ACCOUNT_CANCELLED & deletes session
  studio.updateUserStatus(reg.user.id, { status: 'ACTIVE' });
  const login3 = studio.login({ email: 'remember@pack.co.th', password: 'Password123', rememberMe: true });
  db.sqlite.prepare("UPDATE studio_users SET status = 'PENDING_DELETE' WHERE id = ?").run(reg.user.id);
  const cancelledCheck = studio.authenticateDetailed(`Bearer ${login3.token}`);
  assert.equal(cancelledCheck.ok, false);
  assert.equal(cancelledCheck.status, 403);
  assert.equal(cancelledCheck.code, 'ACCOUNT_CANCELLED');

  // Direct SUSPENDED status (without deleting session first) returns 403 ACCOUNT_SUSPENDED
  db.sqlite.prepare("UPDATE studio_users SET status = 'ACTIVE' WHERE id = ?").run(reg.user.id);
  const login4 = studio.login({ email: 'remember@pack.co.th', password: 'Password123', rememberMe: true });
  db.sqlite.prepare("UPDATE studio_orgs SET status = 'SUSPENDED' WHERE id = ?").run(reg.org.id);
  const orgLockedCheck = studio.authenticateDetailed(`Bearer ${login4.token}`);
  assert.equal(orgLockedCheck.ok, false);
  assert.equal(orgLockedCheck.status, 403);
  assert.equal(orgLockedCheck.code, 'ACCOUNT_SUSPENDED');

  // Admin suspending org via updateOrgSubscription immediately revokes active sessions
  studio.updateOrgSubscription(reg.org.id, { status: 'ACTIVE' });
  const login5 = studio.login({ email: 'remember@pack.co.th', password: 'Password123', rememberMe: true });
  studio.updateOrgSubscription(reg.org.id, { status: 'SUSPENDED' });
  const afterOrgSuspend = studio.authenticateDetailed(`Bearer ${login5.token}`);
  assert.equal(afterOrgSuspend.ok, false);
  assert.equal(afterOrgSuspend.status, 401);
  assert.equal(afterOrgSuspend.code, 'SESSION_REVOKED');
});
