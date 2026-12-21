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
