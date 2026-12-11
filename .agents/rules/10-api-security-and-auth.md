---
trigger: glob
globs: 'apps/api/**, apps/worker/**, packages/shared/**'
description: 'Enforces backend security, auth, answer-key protection, and single-owner content rules across API, worker, and shared packages.'
---

# Backend Security, Auth & Content Protection Rules

1. **Zero Client Trust:**
   - Never trust client-sent prices, discounts, user roles, entitlement flags, or remaining free-mock quotas. Compute all authorization and pricing authoritatively on the server.
   - Enforce schema validation on every Fastify route, strict CSP, CORS allowlist, and immutable `audit_logs` on every `/v1/admin/*` mutation.
2. **Auth & OTP Hardening (`P1`):**
   - Normalize Ethiopian phone numbers to E.164 (`+2519...` / `+2517...`).
   - Hash OTP codes before DB storage; enforce 60s resend cooldown, max-5 wrong attempts, IP/phone rate throttling, and max 3 active devices.
   - Rotate refresh tokens with `token_family_id` replay detection (reusing a rotated token revokes the entire family and returns `401`).
   - Use the provider-agnostic `SmsGateway` adapter (`OQ-05` remains `UNVERIFIED` until live key is provisioned).
3. **Answer-Key & Paywall Protection (`P3`):**
   - Free tier allows strictly 2 full timed mocks lifetime (`BR-004`). 3rd timed mock, Practice Mode (`TUTOR`), Topic Practice, or offline pack leases must return `403 ENTITLEMENT_REQUIRED` without an `ACTIVE` entitlement.
   - **Never** include `isCorrect`, right-option markers, or `Explanation` in network payloads for free/unpaid users or during an active `TIMED` exam attempt.
   - Enforce `expiresAt + 30s` server UTC cutoff on response saves (`PUT /v1/exams/attempts/:attemptId/responses`), returning `409 ATTEMPT_LOCKED` and auto-finalizing past cutoff.
4. **Content Provenance & Licensing:**
   - Never hardcode exam questions, options, or blueprints in application code.
   - Never scrape, copy, or paraphrase competitor apps or leaked/live EAES exam questions.
   - Only `PUBLISHED` items with verified `licenceStatus` (`ORIGINAL_OWNED` or `LICENSED_PARTNER`) may be served to learners.
