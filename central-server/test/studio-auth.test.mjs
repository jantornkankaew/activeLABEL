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

test('Google OAuth 2.0 redirect flow verifies Google profile via PKCE and exchanges one-time handoff', async () => {
  const oldEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    NODE_ENV: process.env.NODE_ENV,
  };
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-google-secret';

  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(String(init.body || ''));
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(form.get('client_id'), 'test-client-id.apps.googleusercontent.com');
      assert.equal(form.get('client_secret'), 'test-google-secret');
      assert.equal(form.get('code'), 'google-auth-code');
      assert.equal(
        form.get('redirect_uri'),
        'http://127.0.0.1:4180/api/v2/studio/oauth/google/callback',
      );
      assert.ok(form.get('code_verifier'));
      return new Response(JSON.stringify({ access_token: 'google-access-token', token_type: 'Bearer' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      assert.equal(init.headers.Authorization, 'Bearer google-access-token');
      return new Response(
        JSON.stringify({
          sub: 'google-subject-123',
          email: 'new.user@gmail.com',
          email_verified: true,
          name: 'New Google User',
          picture: 'https://example.com/avatar.png',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected OAuth fetch: ${url}`);
  };

  try {
    const studio = createStudioAuthService(db, engine, { seed: true, fetchImpl });
    const googleProvider = studio.getOAuthProviders().find((p) => p.id === 'google');
    assert.equal(googleProvider.configured, true);
    assert.equal(googleProvider.mode, 'oauth2');

    const start = studio.startOAuth({
      provider: 'google',
      redirectUri: 'http://127.0.0.1:4180/api/v2/studio/oauth/google/callback',
      returnOrigin: 'http://127.0.0.1:4180',
      rememberMe: false,
    });
    const authUrl = new URL(start.authUrl);
    assert.equal(authUrl.origin, 'https://accounts.google.com');
    assert.equal(authUrl.pathname, '/o/oauth2/v2/auth');
    assert.equal(authUrl.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
    assert.equal(authUrl.searchParams.get('response_type'), 'code');
    assert.equal(authUrl.searchParams.get('scope'), 'openid email profile');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authUrl.searchParams.get('prompt'), 'select_account');
    const state = authUrl.searchParams.get('state');
    assert.ok(state && state.length >= 64);

    // Unknown state is rejected.
    await assert.rejects(
      () =>
        studio.completeOAuthCallback({
          provider: 'google',
          state: 'bogus-state',
          error: 'access_denied',
        }),
      (err) => err.code === 'OAUTH_STATE_INVALID',
    );

    // Cancelling at Google (access_denied) maps to OAUTH_CANCELLED and consumes state.
    const cancelStart = studio.startOAuth({
      provider: 'google',
      redirectUri: 'http://127.0.0.1:4180/api/v2/studio/oauth/google/callback',
      returnOrigin: 'http://127.0.0.1:4180',
    });
    const cancelState = new URL(cancelStart.authUrl).searchParams.get('state');
    await assert.rejects(
      () =>
        studio.completeOAuthCallback({
          provider: 'google',
          state: cancelState,
          error: 'access_denied',
        }),
      (err) => err.code === 'OAUTH_CANCELLED' && err.returnOrigin === 'http://127.0.0.1:4180',
    );
    assert.equal(calls.filter((c) => c.url.includes('oauth2.googleapis.com/token')).length, 0);

    const callback = await studio.completeOAuthCallback({
      provider: 'google',
      code: 'google-auth-code',
      state,
      ip: '127.0.0.1',
    });
    assert.equal(callback.ok, true);
    assert.equal(callback.provider, 'google');
    assert.equal(callback.returnOrigin, 'http://127.0.0.1:4180');
    assert.ok(callback.handoffCode && callback.handoffCode.length >= 64);
    assert.equal(calls.filter((c) => c.url.includes('oauth2.googleapis.com/token')).length, 1);

    // State is single-use.
    await assert.rejects(
      () =>
        studio.completeOAuthCallback({
          provider: 'google',
          code: 'google-auth-code',
          state,
          ip: '127.0.0.1',
        }),
      (err) => err.code === 'OAUTH_STATE_INVALID' && err.returnOrigin === 'http://127.0.0.1:4180',
    );

    // Handoff code creates the real session once.
    const sess = studio.exchangeOAuthCode({ code: callback.handoffCode, ip: '127.0.0.1' });
    assert.equal(sess.ok, true);
    assert.equal(sess.provider, 'google');
    assert.equal(sess.isNewAccount, true);
    assert.equal(sess.rememberMe, false);
    assert.equal(sess.user.email, 'new.user@gmail.com');
    assert.equal(sess.user.fullName, 'New Google User');
    assert.equal(sess.org.planCode, 'FREE');
    assert.ok(studio.authenticate(`Bearer ${sess.token}`));
    const ttlSec = sess.expiresAt - Math.floor(Date.now() / 1000);
    assert.ok(ttlSec > 11 * 3600 && ttlSec <= 12 * 3600 + 5);

    const identity = db.sqlite
      .prepare('SELECT provider, provider_subject, avatar_url FROM studio_oauth_identities WHERE user_id = ?')
      .get(sess.user.id);
    assert.equal(identity.provider, 'google');
    assert.equal(identity.provider_subject, 'google-subject-123');
    assert.equal(identity.avatar_url, 'https://example.com/avatar.png');

    assert.throws(
      () => studio.exchangeOAuthCode({ code: callback.handoffCode }),
      (err) => err.code === 'OAUTH_CODE_INVALID',
    );

    // A later Google sign-in with the same subject reuses the same account.
    const secondStart = studio.startOAuth({
      provider: 'google',
      redirectUri: 'http://127.0.0.1:4180/api/v2/studio/oauth/google/callback',
      returnOrigin: 'http://127.0.0.1:4180',
    });
    const secondCallback = await studio.completeOAuthCallback({
      provider: 'google',
      code: 'google-auth-code',
      state: new URL(secondStart.authUrl).searchParams.get('state'),
      ip: '127.0.0.1',
    });
    const secondSess = studio.exchangeOAuthCode({ code: secondCallback.handoffCode, ip: '127.0.0.1' });
    assert.equal(secondSess.isNewAccount, false);
    assert.equal(secondSess.user.id, sess.user.id);
    assert.equal(secondSess.org.id, sess.org.id);
    assert.equal(
      db.sqlite.prepare('SELECT COUNT(*) AS cnt FROM studio_users WHERE email = ?').get('new.user@gmail.com').cnt,
      1,
    );

    // Even with Google configured, the legacy client-supplied email completion cannot bypass OAuth.
    assert.throws(
      () =>
        studio.oauthLoginOrRegister({
          provider: 'google',
          email: 'new.user@gmail.com',
          fullName: 'Spoofed User',
        }),
      (err) => err.code === 'OAUTH_VERIFICATION_REQUIRED',
    );
  } finally {
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
