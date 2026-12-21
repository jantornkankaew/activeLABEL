import test from 'node:test';
import assert from 'node:assert/strict';
import { openErpDatabase } from '../db.mjs';
import { createErpEngine } from '../erp-engine.mjs';
import { createStudioAuthService } from '../studio-auth.mjs';

test('Studio v1 1:1 registration, FREE quota enforcement, Admin upgrade & feature flags', () => {
  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  const studio = createStudioAuthService(db, engine, { seed: true });

  // 1. Self-register creates ERP customer + org + owner user on FREE plan (10 labels)
  const reg = studio.register({
    fullName: 'Somchai Test',
    companyName: 'Test Print Co., Ltd.',
    email: 'somchai@testprint.co.th',
    password: 'password123',
  });
  assert.equal(reg.ok, true);
  assert.ok(reg.token);
  assert.equal(reg.org.planCode, 'FREE');
  assert.equal(reg.user.role, 'owner');
  assert.equal(reg.entitlements.maxLabels, 10);
  assert.equal(reg.entitlements.usedLabels, 0);
  assert.equal(reg.entitlements.features.batchPrint, false);
  assert.equal(reg.entitlements.features.aiDesigner, false);
  assert.equal(reg.entitlements.features.multiAcross, true);

  // Confirm ERP customer was linked automatically
  const erpCust = db.sqlite.prepare('SELECT id, name FROM customers WHERE id = ?').get(reg.org.customerId);
  assert.ok(erpCust);
  assert.equal(erpCust.name, 'Test Print Co., Ltd.');

  // Authenticate via Bearer token
  const auth = studio.authenticate(`Bearer ${reg.token}`);
  assert.ok(auth);
  assert.equal(auth.user.email, 'somchai@testprint.co.th');

  // 2. Creating 10 labels succeeds; 11th new label returns 403 QUOTA_EXCEEDED
  for (let i = 1; i <= 10; i++) {
    const saved = studio.upsertLabel(auth, {
      id: `lbl-${i}`,
      title: `Label ${i}`,
      doc: { width: 50, height: 30, objects: [] },
    });
    assert.equal(saved.entitlements.usedLabels, i);
  }

  // Updating an existing label does NOT consume extra quota
  const upd = studio.upsertLabel(auth, {
    id: 'lbl-1',
    title: 'Label 1 Updated',
    doc: { width: 60, height: 40, objects: [] },
  });
  assert.equal(upd.entitlements.usedLabels, 10);
  assert.equal(upd.label.title, 'Label 1 Updated');

  // 11th label fails with QUOTA_EXCEEDED
  assert.throws(
    () =>
      studio.upsertLabel(auth, {
        id: 'lbl-11',
        title: 'Label 11',
        doc: { width: 50, height: 30, objects: [] },
      }),
    (err) => err.status === 403 && err.code === 'QUOTA_EXCEEDED',
  );

  // Publishing to Company Library on FREE fails with FEATURE_LOCKED
  assert.throws(
    () =>
      studio.upsertLabel(auth, {
        id: 'lbl-1',
        title: 'Shared Label',
        visibility: 'company',
        doc: { width: 50, height: 30, objects: [] },
      }),
    (err) => err.status === 403 && err.code === 'FEATURE_LOCKED',
  );

  // 3. Upgrade request appears in Admin overview
  const reqRes = studio.requestUpgrade(auth, { targetPlan: 'PRO', note: 'Need Batch CSV' });
  assert.equal(reqRes.entitlements.upgradeRequestedPlan, 'PRO');
  let adm = studio.getAdminOverview();
  assert.equal(adm.pendingUpgradeCount, 1);

  // 4. Admin upgrades org to PRO (unlimited) & clears request → 11th label succeeds
  const upg = studio.updateOrgSubscription(reg.org.id, {
    planCode: 'PRO',
    clearUpgradeRequest: true,
  });
  assert.equal(upg.entitlements.planCode, 'PRO');
  assert.equal(upg.entitlements.maxLabels, -1);
  assert.equal(upg.entitlements.upgradeRequestedPlan, '');
  assert.equal(upg.entitlements.features.batchPrint, true);
  assert.equal(upg.entitlements.features.aiDesigner, true);

  adm = studio.getAdminOverview();
  assert.equal(adm.pendingUpgradeCount, 0);

  const authAfter = studio.authenticate(`Bearer ${reg.token}`);
  const lbl11 = studio.upsertLabel(authAfter, {
    id: 'lbl-11',
    title: 'Label 11 Unlocked',
    doc: { width: 50, height: 30, objects: [] },
  });
  assert.equal(lbl11.entitlements.usedLabels, 11);

  // 5. Admin edits FREE plan flags → immediately reflected on demo org
  const freePlan = studio.upsertPlan({
    code: 'FREE',
    name: 'Free Starter',
    priceThb: 0,
    maxLabels: 15,
    maxUsers: 1,
    description: 'Updated free plan',
    features: {
      batchPrint: true,
      aiDesigner: false,
      rfidEncode: false,
      companyTemplates: false,
      multiAcross: true,
      serialization: true,
    },
  });
  assert.equal(freePlan.maxLabels, 15);
  const demoLogin = studio.login({ email: 'demo@siamfresh.co.th', password: 'demo1234' });
  assert.equal(demoLogin.entitlements.maxLabels, 15);
  assert.equal(demoLogin.entitlements.features.batchPrint, true);
});

test('Studio OAuth providers & social sign-up/link reuse accounts without duplicates', () => {
  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  const studio = createStudioAuthService(db, engine, { seed: true });

  const providers = studio.getOAuthProviders();
  assert.deepEqual(providers.map((p) => p.id), ['google', 'microsoft', 'line', 'apple']);

  // First Google sign-in creates a brand new 1:1 org + ERP customer on FREE
  const g1 = studio.oauthLoginOrRegister({
    provider: 'google',
    email: 'anucha.g@gmail.com',
    fullName: 'Anucha Google',
    companyName: 'Anucha Packaging',
  });
  assert.equal(g1.ok, true);
  assert.equal(g1.isNewAccount, true);
  assert.equal(g1.org.planCode, 'FREE');
  assert.equal(g1.provider, 'google');

  // Second Google sign-in reuses the exact same user & org
  const g2 = studio.oauthLoginOrRegister({
    provider: 'google',
    email: 'anucha.g@gmail.com',
    fullName: 'Anucha Google',
  });
  assert.equal(g2.isNewAccount, false);
  assert.equal(g2.user.id, g1.user.id);
  assert.equal(g2.org.id, g1.org.id);

  // Signing in with LINE using same email links identity to the same account
  const l1 = studio.oauthLoginOrRegister({
    provider: 'line',
    email: 'anucha.g@gmail.com',
    fullName: 'Anucha LINE',
  });
  assert.equal(l1.isNewAccount, false);
  assert.equal(l1.user.id, g1.user.id);
  assert.equal(l1.org.id, g1.org.id);

  const identities = db.sqlite.prepare('SELECT provider FROM studio_oauth_identities WHERE user_id = ?').all(g1.user.id);
  assert.equal(identities.length, 2);
});
