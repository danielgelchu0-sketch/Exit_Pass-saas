---
trigger: glob
globs: '*payment*, *chapa*, *order*, *webhook*, *reconcil*, apps/worker/**'
description: 'Enforces Chapa checkout, webhook HMAC, server-side verify, and pg-boss reconciliation safety.'
---

# Chapa Payments & Reconciliation Rules

1. **Server-Side Verify Only (`BR-002`):**
   - Grant `Entitlement.status = 'ACTIVE'` **only** after server-side verification against Chapa's `/transaction/verify/<tx_ref>` endpoint confirms:
     1. Matching `tx_ref`
     2. Exact matching `amount` (integer ETB minor units)
     3. `currency === "ETB"`
     4. `status === "success"`
   - **Never** grant access from client redirect parameters or unverified webhooks.
2. **Webhook Hardening:**
   - Persist raw webhook payload into `payment_events` **before** returning `200 OK`.
   - Compare HMAC signatures (`x-chapa-signature` / `Chapa-Signature`) in constant time using `crypto.timingSafeEqual`.
3. **Idempotency & Concurrency:**
   - Never reuse a `tx_ref`.
   - Require `Idempotency-Key` on `POST /v1/orders`; ignore client-supplied price fields and read `PriceVersion.amountMinor` from DB.
   - Process webhooks, polling, manual admin re-verify, and `pg-boss` 2-minute reconciliation idempotently inside guarded `PENDING -> PAID` atomic DB transactions.
4. **Mandatory Testing & Vendor Check:**
   - Verify endpoints/headers/payloads against `docs/05_API_AND_PAYMENT_SPEC.md` and `docs/00_OPEN_QUESTIONS.md` (`OQ-08`) before coding; log any discrepancies in `docs/00_OPEN_QUESTIONS.md`.
   - Add signed-fixture tests for valid webhook, concurrent replay, amount/currency mismatch, failure path, and `pg-boss` reconciliation (recovery of missed webhooks, >24h expiration, `DISPUTED` mismatch flagging).
