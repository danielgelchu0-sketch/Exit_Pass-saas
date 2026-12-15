# Exit_Pass — MVP Implementation Plan (v1.0)

**Status:** APPROVED (v1.0 Lean Offline-Capable MVP Scope)  
**Execution Rule:** Build **Phases `P0`–`P10`** below (`P9` authorized for Play Store TWA Companion Mode & `/delete-account`; `P10` authorized for Hybrid Email/SMS Verification & Super Admin multi-device exemption). Everything remaining under **Version 2 (v2.0) Backlog** is explicitly **out of MVP scope**—do not implement remaining v2 routes, UI, or jobs even if unused tables exist in `infra/db/schema.prisma`.  
**Single-Operator Rule:** The founder operates the entire platform (`SUPER_ADMIN` / `OPS_ADMIN`). Do not build multi-role content peer-review gates (`CONTENT_AUTHOR`/`CONTENT_REVIEWER` separation) or `GROUP_ADMIN` dashboards in MVP.

---

## Phase P0: Foundation (Complete Remaining Wiring)

- [x] **P0-01 Monorepo & Package Layout** *(Scaffolded: `apps/*`, `packages/*`, strict TS config, root scripts)*
- [x] **P0-02 Tooling, Design Tokens & Font Assets** *(Scaffolded: ESLint, Prettier, Tailwind, `tokens.css`, Inter + Noto Sans Ethiopic)*
- [x] **P0-03 CI Skeleton & Bundle Budget Gate** *(Scaffolded: `.github/workflows/ci.yml`, `scripts/check-bundle-budget.mjs` ≤ 250 KB)*
- [x] **P0-04 Environment Config, Database & Worker Wiring**
  - **Goal:** Finish wiring `apps/api` (Fastify bootstrap, `/health`, Prisma client, CORS/CSP headers), `apps/worker` (`pg-boss` bootstrap), and `packages/shared` (ETB minor-unit money helpers, error codes, `Africa/Addis_Ababa` + Ge'ez date helpers). *(S3/MinIO optional in MVP if encrypted offline packs are served directly via API/CDN.)*
  - **Satisfies:** `NFR-005`, `NFR-007`, `NFR-011`, `docs/03 §1, §6`
  - **Acceptance Criteria:** `apps/api` and `apps/worker` start cleanly against Postgres 16, `/health` returns `200`, and `npm run typecheck` passes.
- [x] **P0-05 Observability & PII-Scrubbed Logging Baseline** *(Implemented in `apps/api/src/observability/logger.ts` + tests; wire into Fastify instance in `P0-04`)*

---

## Phase P1: Identity, Auth & Learner Profile (Prerequisites: P0)

- [x] **P1-01 Phone Normalization & OTP Challenge Service**
  - **Goal:** Implement `POST /v1/auth/otp/request` with Ethiopian E.164 normalization (`+2519...`/`+2517...`), consent capture, hashed expiring `OtpChallenge`, 60s resend cooldown, and provider-agnostic `SmsGateway` adapter (mock adapter locally until `OQ-05` key is supplied).
  - **Satisfies:** `FR-001`
  - **Acceptance Criteria:** Raw OTP is hashed before DB insert and never logged; invalid phone formats reject `400`; 60s cooldown enforced.
- [x] **P1-02 OTP Verification, Throttling & Device Binding**
  - **Goal:** Implement `POST /v1/auth/otp/verify` with max-5 attempt enforcement, IP/phone rate throttling, `Device` registration (max 3 active devices), and `User`/`PhoneIdentity` upsert.
  - **Satisfies:** `FR-002`, `NFR-007`
  - **Acceptance Criteria:** 6th wrong OTP returns `423`/`429` and invalidates challenge; valid OTP issues access JWT (15m) + refresh token.
- [x] **P1-03 Rotating Refresh Tokens & Session Management**
  - **Goal:** Implement `POST /v1/auth/refresh` with token-family replay revocation and `POST /v1/auth/logout`.
  - **Satisfies:** `FR-002`, `NFR-007`
  - **Acceptance Criteria:** Reusing a rotated refresh token revokes the entire `token_family_id` and returns `401`.
- [x] **P1-04 Learner Profile, Catalog Selection, Auth UI & Static How-to-Use/FAQ**
  - **Goal:** Implement `GET /v1/catalog/disciplines`, `GET /v1/catalog/institutions`, `PATCH /v1/me/profile`, mobile-first login + onboarding screens (`apps/web`), a concise static **"How to Use / FAQ"** page (`/help`, works offline, explains the 4 steps, Exam vs Practice mode, 50% pass mark, offline study, and payment help), and an easily accessible **Help / Telegram DM (`https://t.me/<VITE_SUPPORT_TELEGRAM_HANDLE>`)** link on login and navigation/footer (hidden during active `TIMED` exams).
  - **Satisfies:** `FR-003`, `FR-027`
  - **Acceptance Criteria:** Learner signs in with phone OTP, picks an active discipline + institution, persists `dataSaverPref`, can read `/help` FAQ in plain English, and can open `@Exit_pass` Telegram support from login, FAQ, or app shell navigation.

---

## Phase P2: Single-Owner Content Store & KaTeX (Prerequisites: P0, P1)

- [x] **P2-01 Academic Catalog, Blueprints & Sittings Validation**
  - **Goal:** Implement `packages/content-schema` validation for `Discipline`, `Blueprint`, `BlueprintModule` (weights summing to 100%), and `ExamSitting`, plus a seed/import CLI script for initial Wave-1 disciplines.
  - **Satisfies:** `FR-003`, `FR-025`, `NFR-011`
  - **Acceptance Criteria:** Schema rejects blueprints whose module weights do not sum to 100%; seed script loads valid sample catalog & mock exam cleanly.
- [x] **P2-02 Question, Option, Explanation & Direct Publish Repository**
  - **Goal:** Implement content repository supporting `Question`, `QuestionOption`, `Explanation` (with optional `amharicConceptNotes`), provenance/licence status (`ORIGINAL_OWNED` / `LICENSED_PARTNER`), `versionNumber` increments, and direct `ADMIN` publish (`DRAFT` → `PUBLISHED`) without multi-role peer-review gates.
  - **Satisfies:** `FR-024`
  - **Acceptance Criteria:** Only `PUBLISHED` items with verified `licenceStatus` reach learners; edits do not mutate historical `AttemptResponse` snapshots.
- [x] **P2-03 Pre-Rendered KaTeX Pipeline**
  - **Goal:** Pre-render KaTeX math in stems/options/rationales during save/publish into static HTML so client math renders with zero layout shift.
  - **Satisfies:** `NFR-001`, `NFR-002`, `NFR-009`, `NFR-010`
  - **Acceptance Criteria:** Published math stems render with `CLS = 0` on 360px viewport and scroll cleanly inside math containers.

---

## Phase P3: Timed CBT Exam Engine & Free-Tier Paywall (Prerequisites: P1, P2)

- [x] **P3-01 Mock Exam, Practice Mode & 2-Free-Mock Paywall Gate**
  - **Goal:** Implement `GET /v1/exams/mocks` and `POST /v1/exams/attempts` supporting both `TIMED` (Exam Mode) and `TUTOR` (Practice Mode, optionally filtered by `blueprintModuleId` + `questionLimit` for Topic Practice). Enforce `BR-004`: free users get 2 full timed mocks lifetime; 3rd mock or Practice Mode/Topic Practice requires an `ACTIVE` Season Pass (`403 ENTITLEMENT_REQUIRED` translated in UI to plain English).
  - **Satisfies:** `FR-004`, `FR-005`, `BR-004`
  - **Acceptance Criteria:** 3rd free timed mock or unpaid Practice Mode attempt returns `403 ENTITLEMENT_REQUIRED`, and the UI displays the plain-English Season Pass upgrade card (never showing raw `403 ENTITLEMENT_REQUIRED` to users).
- [x] **P3-02 Per-Session Question Delivery & Answer Protection**
  - **Goal:** Implement `GET /v1/exams/attempts/:attemptId/items` with per-session delivery, lightweight user/device watermarking, and strict omission of `isCorrect`/`Explanation` in `TIMED` mode.
  - **Satisfies:** `FR-005`, `docs/03 §5`
  - **Acceptance Criteria:** Network payload during `TIMED` attempt contains zero answer keys or rationales.
- [x] **P3-03 Server-Side Timing & Response Persistence**
  - **Goal:** Implement `PUT /v1/exams/attempts/:attemptId/responses` enforcing `expiresAt + 30s` server UTC cutoff and atomic response upserts.
  - **Satisfies:** `FR-006`
  - **Acceptance Criteria:** Submissions past `expiresAt + 30s` return `409 ATTEMPT_LOCKED` and auto-finalize the attempt.
- [x] **P3-04 Deterministic Scoring & Post-Submit / Practice Review**
  - **Goal:** Implement `POST /v1/exams/attempts/:attemptId/submit` and `GET /v1/exams/attempts/:attemptId/result` computing total score (`scoreCorrect / scoreTotal`, `scorePercent`), `passed` (`scorePercent >= passMarkPercent`, default 50%), topic breakdown, per-question `isCorrect` + right option + written rationale, and immediate single-question answer check in `TUTOR` (Practice) mode.
  - **Satisfies:** `FR-007`
  - **Acceptance Criteria:** Repeat submit calls are idempotent; unit tests verify exact scoring, `50%` pass/fail boundary, and auto-submit on timeout.
- [x] **P3-05 Mobile & Desktop Exam Player & Review UI**
  - **Goal:** Build `apps/web` exam player & review screens implementing `docs/02 §5 & §8`: Exam Mode (56px top bar, ≥ 48px option rows, navigator sheet, `0ms` animations), Practice Mode (immediate `Correct`/`Wrong` + explanation below question), and Post-Exam Review showing score out of total, **`Passed`** (≥ 50%) or **`Failed`** (< 50%), **`Correct`/`Wrong`** below every question, and **`All | Wrong Only | Flagged`** filter tabs using plain English everywhere.
  - **Satisfies:** `NFR-009`, `NFR-010`, `docs/02 §5, §8`
  - **Acceptance Criteria:** Zero horizontal overflow at `360px`; all touch targets ≥ 48px; zero animations in `TIMED` mode; post-submit & timeout results display `Passed`/`Failed`, per-question `Correct`/`Wrong`, and `Wrong Only` filtering.

---

## Phase P4: Chapa Payments, Entitlements & Reconciliation (Prerequisites: P1, P2)

- [x] **P4-01 Product Catalog, Price Versions & Order Creation**
  - **Goal:** Implement `GET /v1/catalog/products` and `POST /v1/orders` using server-side `PriceVersion.amountMinor` (ETB integer minor units) and `Idempotency-Key`.
  - **Satisfies:** `FR-008`, `BR-007`
  - **Acceptance Criteria:** Client-supplied price fields are ignored; duplicate `Idempotency-Key` returns original `PENDING` order.
- [x] **P4-02 Chapa Checkout Initialization**
  - **Goal:** Implement `POST /v1/payments/chapa/initialize` generating unique `tx_ref` and calling Chapa `/v1/transaction/initialize` (`docs/05`), reusing valid active `checkout_url` on duplicate taps.
  - **Satisfies:** `FR-009`
  - **Acceptance Criteria:** Unique `tx_ref` persisted; duplicate taps reuse active `checkout_url`; sandbox/mock tests pass.
- [x] **P4-03 Hardened Chapa Webhook & Server-Side Verify Activation**
  - **Goal:** Implement `POST /v1/payments/chapa/webhook` (raw body capture, constant-time HMAC check, `PaymentEvent` persistence before `200`, mandatory `/transaction/verify/<tx_ref>` verifying `tx_ref`, `amount`, `currency === "ETB"`, `status === "success"`, and atomic `Payment`/`Order`/`Entitlement` TX).
  - **Satisfies:** `FR-010`, `FR-011`, `BR-001`, `BR-002`
  - **Acceptance Criteria:** Signed-fixture, concurrent replay, and amount/currency mismatch tests pass; client redirect never grants access.
- [x] **P4-04 pg-boss Payment Reconciliation Worker**
  - **Goal:** Implement 2-minute `pg-boss` cron verifying `PENDING` orders > 5 min old against Chapa, expiring orders > 24h old, and marking mismatches `DISPUTED`.
  - **Satisfies:** `FR-012`, `BR-002`
  - **Acceptance Criteria:** Integration tests verify recovery of missed-webhook orders, expiration of stale orders, and mismatch flagging.
- [x] **P4-05 Entitlements, Expiry & Checkout Status UI**
  - **Goal:** Implement `GET /v1/entitlements/me`, `GET /v1/orders/:orderId`, `GET /v1/orders/me`, server-UTC `valid_until` expiry evaluation, and `/checkout` + `/checkout/status` polling UI in plain English (`"Checking your payment..."` → `"Pass Active"`) with a prominent **"Contact Support on Telegram (`@Exit_pass`)"** button + 1-tap **"Copy Payment Reference"** helper (no support hours shown).
  - **Satisfies:** `FR-004`, `FR-011`, `FR-013`, `BR-001`, `BR-003`
  - **Acceptance Criteria:** Entitlements expire automatically at server `valid_until` while respecting in-flight attempts (`EC-03`); Season Pass paywall converts free user to paid user; pending/failed checkout displays plain-English status, Telegram DM button, and copyable reference.

---

## Phase P5: Lean Offline Dorm Mode & Data-Saver PWA (Prerequisites: P3, P4)

- [x] **P5-01 Workbox Service Worker & Safe Reload Prompt**
  - **Goal:** Configure `vite-plugin-pwa` (Workbox) app-shell caching so the PWA loads offline and prompts for updates without ever reloading during an active `IN_PROGRESS` exam.
  - **Satisfies:** `FR-026`, `NFR-001`, `NFR-002`
  - **Acceptance Criteria:** SW waiting state never interrupts or reloads an active exam; prompts only outside active attempts.
- [x] **P5-02 Paid-Only Encrypted Offline Pack API & Builder**
  - **Goal:** Implement `GET /v1/offline/packs` and `POST /v1/offline/packs/:packId/lease` (strictly gated to `ACTIVE` entitlements; `403 ENTITLEMENT_REQUIRED` for free tier) delivering versioned discipline packs encrypted with AES-GCM-256 and a short-lived (max 7-day, capped at `Entitlement.valid_until`) device-bound session key.
  - **Satisfies:** `FR-014`, `NFR-004`, `BR-004`
  - **Acceptance Criteria:** Free-tier requests return `403`; paid user receives encrypted pack payload + checksum + bounded key lease; pack contains zero plaintext answers at rest.
- [x] **P5-03 Dexie Encrypted Storage, Offline Exam/Practice & Clock-Tamper Guard**
  - **Goal:** Implement `apps/web` Dexie.js storage keeping encrypted pack blobs at rest, in-memory per-item decryption for offline Exam Mode, Practice Mode, and Topic Practice, non-blocking `"Studying Offline"` badge, and monotonic elapsed-time vs `last_known_server_utc` clock-rollback lock (> 5 min rollback or > 7 day lease).
  - **Satisfies:** `FR-015`, `EC-04`, `docs/03 §4`
  - **Acceptance Criteria:** Inspecting IndexedDB shows ciphertext blobs only (no plaintext answer keys); paid user can run offline timed mocks, topic practice, and `Correct`/`Wrong` review; rolling clock back locks new offline attempts and prompts online re-sync in plain English.
- [x] **P5-04 Idempotent Offline Attempt Sync**
  - **Goal:** Implement `POST /v1/sync/attempts` and client Dexie outbox flusher syncing completed offline attempts/responses idempotently by `(device_id, client_event_id)`, honoring a 24h post-expiry sync grace window, and flagging synced attempts `UNVERIFIED_OFFLINE`.
  - **Satisfies:** `FR-016`, `EC-05`, `EC-11`
  - **Acceptance Criteria:** Replayed/duplicate/out-of-order sync batches produce zero duplicate rows; offline attempts appear in history/readiness tagged `UNVERIFIED_OFFLINE`.
- [x] **P5-05 Data-Saver Mode**
  - **Goal:** Implement Data-Saver toggle (auto-enabled when `navigator.connection.saveData === true`) blocking non-essential image downloads and rendering accessible alt-text placeholders with an on-demand "Load image" button.
  - **Satisfies:** `FR-027`, `NFR-012`
  - **Acceptance Criteria:** Zero image network requests fire when Data-Saver is active until user taps "Load image".

---

## Phase P6: Pass Readiness (Prerequisites: P3, P5)

- [x] **P6-01 Blueprint Mastery Aggregation & Readiness API**
  - **Goal:** Update `MasterySnapshot` on online submit and offline sync per `(userId, blueprintModuleId)` and implement `GET /v1/readiness/me` computing qualitative band (`Not yet` / `Borderline` / `On track`) + top 3 weak modules + method summary (`BR-008`, strictly zero numeric pass probability).
  - **Satisfies:** `FR-017`, `BR-008`
  - **Acceptance Criteria:** Minimum sample threshold enforced before issuing `On track`; response never contains numeric pass probability; unit tests cover edge cases.
- [x] **P6-02 Readiness Dashboard UI**
  - **Goal:** Build learner Readiness view showing plain-English band (`"Needs More Practice"` / `"Almost Ready"` / `"Ready to Pass"`), per-topic progress bars, top 3 weakest topics with a **"Practice This Topic"** button, offline-data note (`"Includes offline practice"`), and method/limits disclosure.
  - **Satisfies:** `FR-017`, `BR-008`, `docs/02 §8`
  - **Acceptance Criteria:** Topic progress bars, plain-English labels, and method/limits disclosure render clearly; zero unverified probability percentages in DOM.

---

## Phase P7: Single-Operator Admin Dashboard (Prerequisites: P2, P4)

- [x] **P7-01 Single-Admin Auth Guard & Catalog / Sitting / Pricing Manager**
  - **Goal:** Gate `/admin` and `/v1/admin/*` to `SUPER_ADMIN` / `OPS_ADMIN` (single operator) and build straightforward CRUD UI + endpoints for `Discipline`, `Blueprint`, `ExamSitting` (`Africa/Addis_Ababa`), and ETB `PriceVersion`s.
  - **Satisfies:** `FR-025`, `BR-007`
  - **Acceptance Criteria:** Owner can launch a discipline, edit blueprint weights (100%), set exam sitting dates, and publish new ETB prices without altering past orders.
- [x] **P7-02 Question, Mock Exam & Bulk Import Manager**
  - **Goal:** Build straightforward Admin UI + endpoints (`/v1/admin/questions*`, `/v1/admin/mocks*`, bulk JSON import) allowing the solo owner to create, edit, preview KaTeX, assign custom metadata fields, and directly publish questions and mock exams (`DRAFT` → `PUBLISHED`).
  - **Satisfies:** `FR-024`
  - **Acceptance Criteria:** Owner can create/import questions, preview rendered math, and publish mocks directly to learners and offline packs.
- [x] **P7-03 Order Lookup & Manual Chapa Re-Verify**
  - **Goal:** Build Admin Orders screen (`GET /v1/admin/orders`, `GET /v1/admin/orders/:orderId`, `POST /v1/admin/orders/:orderId/reverify`) to inspect `PaymentEvent`s and manually trigger Chapa verification for stuck student payments.
  - **Satisfies:** `FR-023`
  - **Acceptance Criteria:** Owner can look up a student's order by phone/`tx_ref` and re-verify against Chapa idempotently.

---

## Phase P8: MVP Verification & Launch Gate (Prerequisites: P1–P7)

- [x] **P8-01 Core Automated Test Gate & Bundle Budget Check**
  - **Goal:** Verify full test suite passes (Chapa signed webhook/verify/mismatch/reconcile, exam scoring, 2-mock paywall, offline sync deduplication, clock-tamper guard, PII log redaction) and `apps/web` gzipped initial shell ≤ 250 KB.
  - **Satisfies:** `NFR-002`, `NFR-008`, `CLAUDE.md §10`
  - **Acceptance Criteria:** `npm run lint && npm run format && npm run typecheck && npm test --workspaces --if-present && npm run build && npm run budget` all pass green.
- [x] **P8-02 Staging Smoke Test, Mobile Viewport Check & Backup Runbook**
  - **Goal:** Document `infra/` deploy + Postgres PITR backup/restore steps, test full learner flow on Chapa sandbox and `360×800` mobile Chrome viewport, and verify plain-English copy, `/help` How-to-Use/FAQ page, and `@Exit_pass` Telegram DM links across login, app shell, and checkout status (without appearing during `TIMED` exams).
  - **Satisfies:** `NFR-001`, `NFR-006`, `docs/02 §8`
  - **Acceptance Criteria:** End-to-end flow (OTP login → `/help` FAQ → 2 free mocks + `Passed`/`Failed` review → paywall → Chapa sandbox checkout → offline Study & Topic Practice → online sync → readiness) and Telegram links verified on 360px viewport.

---

## Phase P9: Google Play Store TWA Companion Mode & Data Deletion (Prerequisites: P1, P4, P8)

- [x] **P9-01 TWA Detection, Digital Asset Links & Workbox Safe Routing**
  - **Goal:** Add `apps/web/src/lib/twa.ts` (`?source=twa` session persistence, `android-app://` referrer, `VITE_PLAY_TWA_MODE`), serve `apps/web/public/.well-known/assetlinks.json` (configurable for `et.exitpass.app` + Play App Signing SHA-256), and exclude `/^\/\.well-known\//` from Workbox `navigateFallbackDenylist` in `apps/web/vite.config.ts`.
  - **Satisfies:** `FR-029`, `OQ-15`
  - **Acceptance Criteria:** TWA mode detects reliably across SPA navigation; `/.well-known/assetlinks.json` is never intercepted by Workbox.
- [x] **P9-02 Play-Compliant Companion UI, Auto-Refresh & Web Install Prompt**
  - **Goal:** When `isPlayTwa === true`, suppress all Chapa checkout CTAs, ETB prices, and external purchase links across `SeasonPassUpgradeCard`, `/checkout`, `/checkout/status`, and `App.tsx`, replacing them with Companion Mode status + `"Refresh Pass Status"` + `visibilitychange`/`focus` entitlement auto-refresh. Display explicit non-EAES/non-MoE disclaimer, and add 1-tap `beforeinstallprompt` `"Install App"` prompt for regular mobile web (`!isPlayTwa`).
  - **Satisfies:** `FR-029`, `OQ-15`
  - **Acceptance Criteria:** Zero checkout/external payment links appear in TWA DOM; returning from browser payment auto-refreshes pass status; regular web shows install CTA when installable.
- [x] **P9-03 Payment-Only Web Checkout Scope (`checkoutOnly`) & Cross-Browser `/checkout` Auth**
  - **Goal:** Support optional `checkoutOnly: true` on `POST /v1/auth/login` (without replacing the learner's bound TWA `Device`) issuing a `checkout_only` scoped JWT restricted strictly to `GET /v1/entitlements/me`, `POST /v1/orders`, `GET /v1/orders*`, and `POST /v1/payments/chapa/initialize` (returning `403` on exam/offline/profile endpoints), plus phone+password checkout login on `/checkout` when `!isPlayTwa`.
  - **Satisfies:** `FR-008`, `FR-009`, `FR-029`
  - **Acceptance Criteria:** A student bound to a Play TWA device can authenticate and pay via Chapa on any separate web browser without hitting `DEVICE_LIMIT_REACHED` or revoking their phone device; `checkout_only` tokens cannot access exams or offline packs.
- [x] **P9-04 Data Subject Export & Account Erasure API**
  - **Goal:** Implement `GET /v1/me/export` (profile, attempts, orders, entitlements JSON) and `POST /v1/me/erasure-request` (transactional PII erasure: `User.status = 'ERASED'`, clear `displayName`, delete `PhoneIdentity`, revoke `Device`s/`Session`s/`OfflinePackLease`s, write `AuditLog`, retain anonymized financial/order records).
  - **Satisfies:** `FR-028`, `OQ-13`
  - **Acceptance Criteria:** Erased accounts cannot log in or refresh sessions; phone number is wiped from `phone_identities`; financial order rows remain intact without PII.
- [x] **P9-05 Standalone `/delete-account` Web Page & In-App Deletion Entry**
  - **Goal:** Build public `/delete-account` page in `apps/web` supporting both signed-in users and uninstalled-app users (verify phone via OTP/password → confirm phone → execute erasure) and link it from `/help` and account UI.
  - **Satisfies:** `FR-028`, `FR-029`
  - **Acceptance Criteria:** `/delete-account` works end-to-end without requiring the Android app installed and uses plain-English confirmation & completion states.
- [x] **P9-06 Bubblewrap TWA Scaffold, Play Store Runbook & Full Verification Gate**
  - **Goal:** Add `infra/twa/twa-manifest.json` (`et.exitpass.app`, `https://exitpass.et`, `startUrl: "/?source=twa"`) and `infra/twa/README.md` (`.aab` build, Play App Signing SHA-256 setup, Data Safety mapping, 14-day closed test steps), and pass full CI + bundle budget (`<= 250 KB`).
  - **Satisfies:** `FR-028`, `FR-029`, `NFR-002`
  - **Acceptance Criteria:** `npm run lint && npm run format && npm run typecheck && npm test --workspaces --if-present && npm run build && npm run budget` all pass green.

---

## Phase P10: Configurable Hybrid Email/SMS Verification & Admin Multi-Device Exemption (Prerequisites: P1, P9)

- [x] **P10-01 Schema, Specs & Prisma Migration (`email`, `emailVerifiedAt`, `OtpChallenge.channel`)**
  - **Goal:** Update `infra/db/schema.prisma`, `docs/04_DATABASE_SCHEMA.prisma`, and `docs/05_API_AND_PAYMENT_SPEC.md` to add optional `email` + `emailVerifiedAt` on `User` (erased on `FR-028` deletion) and `OtpChannel` (`SMS` | `EMAIL`) + `targetEmail` on `OtpChallenge`, then generate and apply the Prisma migration cleanly.
  - **Satisfies:** `FR-001`, `FR-002`, `FR-028`
  - **Acceptance Criteria:** Migration applies cleanly to PostgreSQL 16; existing phone identities and sessions remain intact; account erasure wipes `User.email` and `User.emailVerifiedAt`.
- [x] **P10-02 `SUPER_ADMIN` & `OPS_ADMIN` Multi-Device Exemption**
  - **Goal:** Exempt `SUPER_ADMIN` and `OPS_ADMIN` roles from `maxActiveDevices = 1` and the 30-day `DEVICE_SWITCH_COOLDOWN` across `auth-repository.ts` and `login-service.ts`, while keeping strict 1-device + 30-day cooldown enforcement for `LEARNER` accounts.
  - **Satisfies:** `FR-002`, `NFR-007`
  - **Acceptance Criteria:** Admin operators can sign in across test URLs/devices without `DEVICE_LIMIT_REACHED` or 30-day blocks; learners remain strictly bound to 1 active device.
- [x] **P10-03 Standard SMTP & Mock `EmailGateway` + Config Flags**
  - **Goal:** Implement `apps/api/src/auth/email-gateway.ts` supporting `EMAIL_PROVIDER=mock|smtp` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE`) and `AUTH_SIGNUP_OTP_CHANNEL=email|sms` + `AUTH_RECOVERY_OTP_CHANNEL=email|sms|auto` in `apps/api/src/config.ts` and `.env.example`, never logging raw OTP codes or SMTP credentials.
  - **Satisfies:** `FR-001`, `NFR-008`
  - **Acceptance Criteria:** Unit tests verify `mock` and `smtp` gateway dispatch, config validation, and zero OTP/credential leakage in Pino logs.
- [x] **P10-04 Hybrid Signup + Email-Only-to-Registered-Email Recovery Flow**
  - **Goal:** Update `otp-service.ts`, `otp-verify-service.ts`, `otp-routes.ts`, and `login-routes.ts` to support:
    1. **Sign Up (`purpose: 'signup'`):** Require Ethiopian phone + email + consent; send OTP via configured `AUTH_SIGNUP_OTP_CHANNEL` (`email` or `sms`), binding `email` + `emailVerifiedAt` on verification.
    2. **Forgot Password / Switch Phone (`purpose: 'recover'`):** Look up the user by phone and send the OTP **strictly to the registered `User.email` already on file** (never an attacker-supplied email; SMS fallback only if no email is saved and SMS is enabled).
    3. **Profile Email Support:** Include `email` and `emailVerified` in `AuthenticatedUserView` and allow adding/updating recovery email cleanly.
  - **Satisfies:** `FR-001`, `FR-002`, `NFR-007`
  - **Acceptance Criteria:** Recovery OTPs never dispatch to unverified/arbitrary input emails; changing `AUTH_SIGNUP_OTP_CHANNEL` switches signup between Email (0 ETB) and SMS without code changes.
- [x] **P10-05 Plain-English Auth UI & Full Verification Gate**
  - **Goal:** Update `LoginPage.tsx`, `api-client.ts`, and `DeleteAccountPage.tsx` with clear Ethiopian-friendly English (*"Email Address"*, *"Check your Gmail app (and Spam folder)"*, *"We sent a 6-digit code to your registered email"*), and pass full `lint`, `format`, `typecheck`, `test`, `build`, and `budget`.
  - **Satisfies:** `FR-001`, `FR-002`, `NFR-002`
  - **Acceptance Criteria:** All workspace tests, TypeScript checks, formatting, and `<= 250 KB` bundle budget pass green.

---

## Version 2 (v2.0) Backlog — DO NOT IMPLEMENT IN MVP

> Explicitly excluded from v1.0 to fit the 1-month Claude Code Pro token budget. Unused schema tables in `infra/db/schema.prisma` remain untouched for clean v2 activation.

- **[v2.0] AI Tutor & Amharic LLM Gateway** (former `P7`: `LlmGateway`, SSE streaming, `TutorSession`, `TutorUsageLedger`, 50-item Amharic bake-off `OQ-06`).
- **[v2.0] Group Purchases & Seat Codes** (former `P8`: `GroupPurchase`, `SeatCode`, `SeatRedemption`, `SELECT ... FOR UPDATE` redemption, seat revocation).
- **[v2.0] Multi-Role Content Authoring & Peer-Review Workflow** (former `P2-03` `SELF_REVIEW_FORBIDDEN`, separate `CONTENT_AUTHOR` / `CONTENT_REVIEWER` dashboards).
- **[v2.0] In-App Support Ticketing & Programmatic Chapa Refund UI** (former `P9-03`, `P9-04`: `SupportTicket` portal and `POST /v1/admin/refunds` — handle via direct support link + Chapa dashboard in v1).
- **[v2.0] Enterprise Scale & Compliance Automation** (former `P10`: k6 load testing, external pen-test, Playwright throttled 3G CI matrix, full Prometheus/OTel dashboards, formal Proclamation No. 1321/2024 ECA filing package).
