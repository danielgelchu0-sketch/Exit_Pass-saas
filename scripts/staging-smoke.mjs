#!/usr/bin/env node
// P8-02: Live staging smoke test runner for Exit_Pass (API + Web + Chapa sandbox init).
// Usage:
//   API_BASE_URL="https://api-staging.exitpass.et" WEB_BASE_URL="https://staging.exitpass.et" node scripts/staging-smoke.mjs
// Optional authenticated + Chapa sandbox init flags:
//   SMOKE_ACCESS_TOKEN="..." (or SMOKE_PHONE="0911234567" + SMOKE_OTP_CODE="123456")
//   SMOKE_RUN_CHAPA_INIT=true

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 10_000;

function readEnv(name) {
  const value = process.env[name];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeBaseUrl(rawUrl, varName) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${varName} must use http:// or https://`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

function maskPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '***';
  return `${digits.slice(0, 4)}****${digits.slice(-4)}`;
}

async function fetchJson(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let json = null;
  if (text.length > 0) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 200) };
    }
  }
  return { status: response.status, headers: response.headers, json, text };
}

async function checkWebSurface(webBaseUrl, timeoutMs) {
  for (const path of ['/', '/help']) {
    const res = await fetch(`${webBaseUrl}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    assert.equal(res.status, 200, `GET ${path} expected HTTP 200, got ${res.status}`);
    const html = await res.text();
    assert.ok(html.includes('Exit_Pass'), `GET ${path} missing Exit_Pass title`);
    assert.ok(
      html.includes('width=device-width'),
      `GET ${path} missing responsive 360px viewport meta tag`,
    );
    console.log(`[PASS] WEB GET ${path} -> 200 (viewport + Exit_Pass shell verified)`);
  }
}

async function resolveAccessToken(apiBaseUrl, timeoutMs) {
  const directToken = readEnv('SMOKE_ACCESS_TOKEN');
  if (directToken !== undefined) {
    console.log('[INFO] Using supplied SMOKE_ACCESS_TOKEN');
    return directToken;
  }

  const phone = readEnv('SMOKE_PHONE');
  const otpCode = readEnv('SMOKE_OTP_CODE');
  if (phone === undefined || otpCode === undefined) {
    return undefined;
  }

  const reqRes = await fetchJson(
    `${apiBaseUrl}/v1/auth/otp/request`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, consentAccepted: true }),
    },
    timeoutMs,
  );
  assert.equal(reqRes.status, 202, `OTP request failed (${reqRes.status})`);
  const challengeId = reqRes.json?.challengeId;
  assert.equal(typeof challengeId, 'string', 'OTP request missing challengeId');

  const verifyRes = await fetchJson(
    `${apiBaseUrl}/v1/auth/otp/verify`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId,
        code: otpCode,
        deviceFingerprint: `staging-smoke-${randomUUID()}`,
        platformLabel: 'Staging Smoke CLI',
      }),
    },
    timeoutMs,
  );
  assert.equal(verifyRes.status, 200, `OTP verify failed (${verifyRes.status})`);
  const accessToken = verifyRes.json?.accessToken;
  assert.equal(typeof accessToken, 'string', 'OTP verify missing accessToken');
  console.log(`[PASS] OTP login verified for ${maskPhone(phone)}`);
  return accessToken;
}

async function main() {
  const rawApiBase = readEnv('API_BASE_URL');
  if (rawApiBase === undefined) {
    console.error(
      'Usage: API_BASE_URL="https://api-staging.exitpass.et" node scripts/staging-smoke.mjs',
    );
    process.exit(1);
  }

  const apiBaseUrl = normalizeBaseUrl(rawApiBase, 'API_BASE_URL');
  const rawWebBase = readEnv('WEB_BASE_URL');
  const webBaseUrl =
    rawWebBase !== undefined ? normalizeBaseUrl(rawWebBase, 'WEB_BASE_URL') : undefined;
  const timeoutMs = Number(readEnv('SMOKE_TIMEOUT_MS') ?? DEFAULT_TIMEOUT_MS);

  const healthRes = await fetchJson(`${apiBaseUrl}/health`, {}, timeoutMs);
  assert.equal(healthRes.status, 200, `GET /health expected 200, got ${healthRes.status}`);
  assert.equal(healthRes.json?.status, 'ok', 'GET /health status must be ok');
  assert.equal(healthRes.json?.db, 'ok', 'GET /health db must be ok');
  console.log('[PASS] API GET /health -> ok');

  const disciplinesRes = await fetchJson(
    `${apiBaseUrl}/v1/catalog/disciplines?launchedOnly=true`,
    {},
    timeoutMs,
  );
  assert.equal(disciplinesRes.status, 200, 'GET /v1/catalog/disciplines failed');
  const disciplines = disciplinesRes.json?.disciplines ?? [];
  assert.ok(
    Array.isArray(disciplines) && disciplines.length > 0,
    'Expected >=1 launched discipline',
  );
  console.log(`[PASS] Catalog disciplines -> ${disciplines.length} launched`);

  const institutionsRes = await fetchJson(`${apiBaseUrl}/v1/catalog/institutions`, {}, timeoutMs);
  assert.equal(institutionsRes.status, 200, 'GET /v1/catalog/institutions failed');
  const institutions = institutionsRes.json?.institutions ?? [];
  assert.ok(Array.isArray(institutions) && institutions.length > 0, 'Expected >=1 institution');
  console.log(`[PASS] Catalog institutions -> ${institutions.length} active`);

  const productsRes = await fetchJson(`${apiBaseUrl}/v1/catalog/products`, {}, timeoutMs);
  assert.equal(productsRes.status, 200, 'GET /v1/catalog/products failed');
  const products = productsRes.json?.products ?? [];
  console.log(`[PASS] Catalog products -> ${products.length} listed`);

  if (webBaseUrl !== undefined) {
    await checkWebSurface(webBaseUrl, timeoutMs);
  }

  const accessToken = await resolveAccessToken(apiBaseUrl, timeoutMs);
  if (accessToken === undefined) {
    console.log(
      '[SKIP] Authenticated & Chapa sandbox steps skipped (set SMOKE_ACCESS_TOKEN or SMOKE_PHONE + SMOKE_OTP_CODE to run).',
    );
    return;
  }

  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  const entitlementRes = await fetchJson(
    `${apiBaseUrl}/v1/entitlements/me`,
    { headers: authHeaders },
    timeoutMs,
  );
  assert.equal(
    entitlementRes.status,
    200,
    `GET /v1/entitlements/me failed (${entitlementRes.status})`,
  );
  console.log(
    `[PASS] Entitlement check -> freeMocksRemaining=${entitlementRes.json?.freeMocksRemaining}`,
  );

  const mocksRes = await fetchJson(
    `${apiBaseUrl}/v1/exams/mocks`,
    { headers: authHeaders },
    timeoutMs,
  );
  assert.equal(mocksRes.status, 200, `GET /v1/exams/mocks failed (${mocksRes.status})`);
  console.log(`[PASS] Mocks list -> ${mocksRes.json?.mocks?.length ?? 0} mocks available`);

  const readinessRes = await fetchJson(
    `${apiBaseUrl}/v1/readiness/me`,
    { headers: authHeaders },
    timeoutMs,
  );
  assert.ok(
    readinessRes.status === 200 || readinessRes.status === 404,
    `GET /v1/readiness/me unexpected status ${readinessRes.status}`,
  );
  console.log(`[PASS] Readiness check -> HTTP ${readinessRes.status}`);

  if (readEnv('SMOKE_RUN_CHAPA_INIT') === 'true') {
    const seasonPass = products.find((p) => p.type === 'SEASON_PASS' && p.isActive);
    assert.ok(
      seasonPass !== undefined,
      'No active SEASON_PASS product found for Chapa sandbox smoke',
    );

    const orderRes = await fetchJson(
      `${apiBaseUrl}/v1/orders`,
      {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Idempotency-Key': `smoke-${randomUUID()}`,
        },
        body: JSON.stringify({ productId: seasonPass.id, quantity: 1 }),
      },
      timeoutMs,
    );
    assert.equal(orderRes.status, 201, `POST /v1/orders failed (${orderRes.status})`);
    const orderId = orderRes.json?.orderId;
    assert.equal(typeof orderId, 'string', 'Order creation missing orderId');

    const returnBase = webBaseUrl ?? 'https://staging.exitpass.et';
    const initRes = await fetchJson(
      `${apiBaseUrl}/v1/payments/chapa/initialize`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          orderId,
          returnUrl: `${returnBase}/checkout/status?orderId=${encodeURIComponent(orderId)}`,
        }),
      },
      timeoutMs,
    );
    assert.equal(
      initRes.status,
      200,
      `POST /v1/payments/chapa/initialize failed (${initRes.status})`,
    );
    const checkoutUrl = initRes.json?.checkoutUrl;
    const txRef = initRes.json?.txRef;
    assert.equal(typeof txRef, 'string', 'Missing txRef from Chapa init');
    assert.ok(
      typeof checkoutUrl === 'string' && checkoutUrl.startsWith('https://'),
      'Expected https:// Chapa sandbox checkoutUrl',
    );
    console.log(`[PASS] Chapa sandbox checkout initialized -> txRef=${txRef}`);
  }
}

main().catch((err) => {
  console.error('[FAIL] Staging smoke check failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
