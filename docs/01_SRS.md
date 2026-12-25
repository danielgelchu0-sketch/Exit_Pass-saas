APPROVED (Human-reviewed; external live vendor/tax confirmations tracked in docs/00_OPEN_QUESTIONS.md)

# Exit_Pass — Software Requirements Specification (SRS)

**Standard:** ISO/IEC/IEEE 29148  
**Project:** Exit_Pass (Ethiopian University Exit Exam Preparation PWA)  
**Target Release:** v1.0 (with v1.1 candidate scope explicitly labelled)  
**Timezone Baseline:** Storage in UTC (`TIMESTAMPTZ`); display in `Africa/Addis_Ababa` (UTC+3).

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the functional, non-functional, business, compliance, and operational requirements for **Exit_Pass**, a mobile-first Progressive Web App (PWA) for Ethiopian university graduates preparing for the national university exit examination. It serves as the authoritative behavioral contract for engineering, design, content operations, legal/tax review, and QA.

### 1.2 Scope
Exit_Pass enables graduating students across prioritized Ethiopian university disciplines to:
1. Register by verifying both a one-time email code and a one-time phone SMS code, then set a password; sign in subsequently on the single registered device with phone number and password.
2. Try one full timed mock and one full mock in untimed Practice Mode for free.
3. Purchase a one-time, exam-season pass priced in Ethiopian Birr (ETB) via Chapa (Telebirr and CBE Birr).
4. Study offline in **Dorm Mode** using encrypted, per-discipline local content packs stored in IndexedDB.
5. Track blueprint-weighted **Pass Readiness** (qualitative readiness band + top 3 weak blueprint modules).
6. Enable the solo platform operator (`SUPER_ADMIN` / `OPS_ADMIN`) to create, edit, and publish disciplines, blueprints, sittings, pricing, questions, and inspect/re-verify Chapa orders via a streamlined **Admin Dashboard**.

*v2.0 Deferred Scope (Explicitly Excluded from v1.0 MVP Implementation):*
- Online AI Tutor SSE gateway + Amharic LLM toggle (`FR-018`, `FR-019`, `OQ-06`).
- Group purchases & single-use Seat Codes (`FR-020`, `FR-021`, `BR-005`).
- Google Play Store TWA wrapper + Companion Mode + standalone `/delete-account` (`FR-028`, `FR-029`, `OQ-15`).
- Multi-role content peer-review gates (`CONTENT_AUTHOR`/`CONTENT_REVIEWER` separation), in-app support ticket portal (`FR-023`), and programmatic Chapa refund UI (`FR-022`).
- Diaspora sponsor-a-student purchase journey (`J-14`, `OQ-14`), Chapa direct charge / USSD push, and numeric pass-probability percentage display (`OQ-11`).

### 1.3 Definitions & Glossary
| Term | Definition |
| --- | --- |
| **EAES** | Educational Assessment and Examination Service (formerly NEAEA), the federal agency coordinating Ethiopia's national university exit exams (`UNVERIFIED` current sitting logistics per `OQ-07`). |
| **Season Pass** | A one-time, time-bounded paid entitlement linked to an `exam_sittings` window; never auto-renews. |
| **Dorm Mode** | Encrypted offline study and timed/tutor mock execution for paid entitlements when campus/dorm internet is unavailable or expensive. |
| **Blueprint** | Versioned syllabus specification per discipline defining modules, competencies, and percentage weights (`OQ-03`). |
| **Readiness Band** | Qualitative readiness indicator (`Not yet`, `Borderline`, `On track`) derived from blueprint-weighted mastery; never a numeric pass probability in v1 (`BR-008`). |
| **Minor Units (Santim)** | Integer ETB currency representation where `100` minor units = `1.00 ETB` (`BR-007`). |
| **Seat Code** | Single-use alphanumeric redemption code funded via a `GroupPurchase` and bound to one user account upon redemption (`BR-005`). |
| **tx_ref** | Unique merchant-generated transaction reference sent to Chapa on checkout initialization and used for idempotent webhook & verify reconciliation. |

### 1.4 Stakeholders
| Stakeholder | Interest / Responsibility |
| --- | --- |
| **Graduating Students (Public & Private Universities)** | Affordable, reliable, low-data exam prep matching official blueprints and real CBT conditions. |
| **Department / Group Admins** | Bulk seat-code procurement, distribution tracking, and receipts for student cohorts. |
| **Content Authors & Reviewers (SMEs)** | Authoring original questions, verifying blueprint alignment, and validating Amharic concept translations. |
| **Operations & Support Staff** | Managing exam calendars, pricing versions, Chapa payment/refund lookups, and student support tickets. |
| **Legal Counsel & Tax Advisor** | Advising on Proclamation No. 1321/2024 (data residency, DPO, DPIA, ECA registration) and VAT/e-invoicing compliance (`OQ-01`, `OQ-04`, `OQ-13`). |
| **Product & Engineering Team** | Delivering and operating the PWA, API, worker, database, and observability stack. |

### 1.5 Assumptions (`A-###`)
| ID | Assumption | Verification / OQ Link |
| --- | --- | --- |
| A-001 | EAES exit exams continue to operate on a seasonal sitting cycle with a configurable pass mark (reported at 50%, `UNVERIFIED` per-sitting changes). | `OQ-07` |
| A-002 | Most target students access the platform primarily on low-end Android smartphones via Chrome/Android WebView over 3G or intermittent campus Wi-Fi. | Product baseline |
| A-003 | Students have access to Telebirr, CBE Birr, or a peer/group buyer who can pay via Chapa hosted/inline checkout in ETB. | `OQ-08`, `OQ-09` |
| A-004 | All launch disciplines can be authored from original materials aligned to official blueprints without using leaked or competitor questions. | `OQ-02`, `OQ-03` |
| A-005 | Ethiopian VAT (15%) and MoR E-Invoicing Directive No. 1142/2026 applicability depend on company registration status and MoR phase onboarding. | `OQ-04` |
| A-006 | Amharic concept explanations are desired alongside an English primary UI (mirroring English university instruction + native concept comprehension). | `OQ-06` |

### 1.6 Dependencies (`DEP-###`)
| ID | Dependency | Impact if Unavailable |
| --- | --- | --- |
| DEP-001 | **Chapa Payment Gateway** (`https://api.chapa.co/v1`, `UNVERIFIED` live fee/host confirmation per `OQ-08`) | Cannot initialize checkout, verify transactions, or process automated refunds. |
| DEP-002 | **Email SMTP and SMS OTP Providers** (`OQ-05` for SMS) | Learners cannot verify email and phone to register or recover accounts. |
| DEP-003 | **LLM Gateway Provider** (`OQ-06`) | AI Tutor online explanations degrade/unavailable; core mock exams and Dorm Mode remain functional. |
| DEP-004 | **S3-Compatible Object Storage** | Diagram media and encrypted offline pack blobs cannot be served/uploaded. |
| DEP-005 | **Hosting Infrastructure & PostgreSQL 16** (`OQ-01`) | Complete platform availability depends on compliant hosting selection. |

### 1.7 Out-of-Scope (v1.0 MVP)
- Recurring / auto-renewing subscriptions.
- Native iOS App Store binary and Google Play Store TWA wrapper (`FR-029`, `OQ-15` — deferred to v2.0; v1.0 ships as a direct Mobile Web PWA).
- AI Tutor LLM streaming (`FR-018`, `FR-019`, `OQ-06` — deferred to v2.0; v1.0 provides static written `Explanation`s post-submit).
- Group purchases & Seat Codes (`FR-020`, `FR-021`, `BR-005` — deferred to v2.0).
- Multi-role peer-review workflows (`SELF_REVIEW_FORBIDDEN`), in-app support ticket portal, and programmatic refund UI (`FR-022`, `FR-023` tickets — deferred to v2.0; v1.0 uses single-operator Admin + direct support link + Chapa dashboard refunds).
- Live peer-to-peer chat, leaderboards, gamified streaks, or social feeds.
- Chapa direct charge / USSD push and Diaspora sponsor-a-student cross-border flow (`OQ-14`).
- Numeric pass probability percentages (prohibited until `OQ-11` is resolved).
- Unreviewed or crowd-sourced unmoderated student questions, or copied/scraped competitor/leaked exam questions (`OQ-02`).

---

## 2. Personas

| ID | Persona | Goals | Device | Connectivity | Payment Means | Pain Points |
| --- | --- | --- | --- | --- | --- | --- |
| **P-01** | **Public-University Student on a Budget** (e.g., 4th/5th-year Engineering or Health Science student outside Addis Ababa) | Pass the exit exam on the first sitting without wasting mobile data or buying expensive printouts. | Low-end Android (2–3 GB RAM, Android 10/11, 32 GB storage), 360px width screen. | Intermittent 3G/4G; uses dorm/campus Wi-Fi in short bursts; enables data-saver. | Telebirr or CBE Birr (or seat code via department). | Expensive data bundles, power/network drops during evening study, confusing English-only textbook jargon, fear of payment failing without receipt. |
| **P-02** | **Private-University Student** (e.g., Business, CS, or Law graduate in Addis Ababa / regional city) | Identify weak blueprint topics early, simulate real CBT timing, get fast step-by-step explanations. | Mid-range Android or iPhone, Chrome/Safari PWA. | Stable 4G mobile data and home/office Wi-Fi. | Telebirr, CBE Birr, or local bank card via Chapa checkout. | Unstructured study materials that do not match EAES blueprint weights; lack of realistic timed CBT pacing. |
| **P-03** | **Group or Department Admin** (University department head, student union rep, or prep coordinator) | Purchase 10–200 passes in one transaction, distribute valid codes fairly to named students, obtain a formal receipt. | Desktop browser or mid-range Android tablet/phone. | Campus broadband or 4G. | Chapa checkout (bulk ETB order) or institutional transfer settled via Chapa. | Spreadsheet chaos, codes shared publicly on Telegram, no visibility into who redeemed which seat, tax receipt requirements. |
| **P-04** | **Diaspora Sponsor** *(v1.1 unless approved)* | Pay for a sibling's or cousin's exam-season pass from abroad and confirm activation without sending cash remittances. | Desktop or iOS/Android mobile browser abroad. | High-speed broadband / 5G. | International debit/credit card or diaspora remittance wallet (`OQ-14`). | Local ETB mobile wallets (Telebirr/CBE Birr) are inaccessible abroad; needs clear confirmation that student received the pass. |
| **P-05** | **Content Reviewer / SME Author** (University lecturer or licensed practitioner) | Author original blueprint-aligned questions, validate KaTeX math rendering, review peer items, verify Amharic concept glossaries. | Laptop/Desktop browser (1280px+). | Office Wi-Fi / broadband. | N/A (internal salaried/contracted contributor). | Clunky rich-text math editors, accidental publishing of unreviewed items, lack of version traceability when blueprints shift. |
| **P-06** | **Operations & Support Admin** | Configure exam sitting dates and ETB price versions, resolve pending Chapa webhooks, issue policy-compliant refunds, answer tickets. | Laptop/Desktop browser (1280px+). | Office broadband. | N/A (internal staff). | Slow manual Chapa dashboard cross-checks, inability to distinguish verified online attempts from offline ones during support disputes. |

---

## 3. User Journeys

Each journey lists its primary actor, flow summary, and exact API endpoints (defined in `docs/05_API_AND_PAYMENT_SPEC.md`).

### J-01: Sign Up & Verify Email and Phone
- **Actor:** P-01, P-02, P-03
- **Flow:** User enters Ethiopian phone number (`+251...`) and email → server normalizes the phone, checks both identifiers, and sends a hashed, expiring email OTP → user verifies email → server sends an SMS OTP to the same phone → user verifies the phone and sets a password → server creates `User`, `PhoneIdentity`, `Device`, and rotating `Session` tokens → user selects target `Discipline` and `Institution`.
- **Endpoints:** `POST /v1/auth/otp/request`, `POST /v1/auth/otp/verify-email`, `POST /v1/auth/otp/request` (`signup_phone`), `POST /v1/auth/otp/verify`, `POST /v1/auth/refresh`, `PATCH /v1/me/profile`, `GET /v1/catalog/disciplines`, `GET /v1/catalog/institutions`.

### J-02: Try a Free Mock and Full-Practice Exam
- **Actor:** P-01, P-02
- **Flow:** Authenticated user selects a trial-eligible full mock for their discipline → server permits one lifetime free `TIMED` attempt and one lifetime free full-mock `TUTOR` attempt (`BR-004`), while requiring an active Season Pass for additional mocks and Topic Practice → the timed attempt delivers questions per session/page (no full bank download), while Practice Mode shows answers after each question.
- **Endpoints:** `GET /v1/exams/mocks`, `POST /v1/exams/attempts`, `GET /v1/exams/attempts/:attemptId/items`, `PUT /v1/exams/attempts/:attemptId/responses`, `POST /v1/exams/attempts/:attemptId/submit`, `GET /v1/exams/attempts/:attemptId/result`.

### J-03: Buy a Season Pass (Chapa Checkout)
- **Actor:** P-01, P-02
- **Flow:** User views active `Product` and current `PriceVersion` (integer ETB minor units, VAT display per `OQ-04`) for an active `ExamSitting` → API confirms at least one published mock exam exists for the user's department → user taps "Buy Season Pass" → API creates `Order` (`PENDING`) using server-side authoritative price and initializes Chapa checkout (`tx_ref`) → user completes Telebirr/CBE Birr payment on Chapa hosted/inline checkout. If the department has no published exam, checkout is unavailable.
- **Endpoints:** `GET /v1/catalog/products`, `P
OST /v1/orders`, `POST /v1/payments/chapa/initialize`.

### J-04: Pass Activation & Server Verification
- **Actor:** P-01, P-02 (and Chapa webhook / reconciliation worker)
- **Flow:** User returns from Chapa redirect to `/checkout/status` showing `pending-payment` state → client polls order status (`GET /v1/orders/:orderId`). Independently, Chapa sends `POST /v1/payments/chapa/webhook` → server persists raw `PaymentEvent`, verifies HMAC-SHA256 signature in constant time, calls Chapa `GET /transaction/verify/<tx_ref>`, checks `tx_ref`, `amount`, `currency === "ETB"`, and `status === "success"` → inside one DB transaction, updates `Payment` (`PAID`), `Order` (`PAID`), and creates `Entitlement` (`ACTIVE`, `valid_until` from `ExamSitting`). Client poll observes `PAID` + `ACTIVE` entitlement and unlocks Dorm Mode & unlimited mocks.
- **Endpoints:** `POST /v1/payments/chapa/webhook`, `GET /v1/orders/:orderId`, `GET /v1/entitlements/me`.

### J-05: Download Encrypted Offline Study Pack (Dorm Mode)
- **Actor:** P-01, P-02 (with `ACTIVE` entitlement)
- **Flow:** User opens Dorm Mode settings on Wi-Fi → client fetches pack manifest for user's discipline → server checks `ACTIVE` entitlement (`BR-004`: denied for free tier) and device registration → client downloads versioned encrypted pack blob (AES-GCM-256) from signed object-storage URL and requests a per-device, short-lived decryption key wrapped for that device → client stores ciphertext + metadata in IndexedDB (Dexie.js) without plaintext answer keys at rest.
- **Endpoints:** `GET /v1/offline/packs`, `POST /v1/offline/packs/:packId/lease`.

### J-06: Sit an Exam Offline (Dorm Mode)
- **Actor:** P-01
- **Flow:** Offline in dorm, user opens PWA (served by Workbox SW) → app verifies local entitlement lease (`valid_until` + grace period against monotonic elapsed time to detect clock rollback) → fetches decryption key from short-lived session memory / renewed lease if online, decrypts pack items in memory per question render → user completes timed or study attempt → `Attempt` and `AttemptEvent` rows are queued locally in Dexie with client-generated UUIDs (`event_id`). Service worker never reloads mid-attempt.
- **Endpoints:** None during offline execution (pre-cached via `GET /v1/offline/packs` and `POST /v1/offline/packs/:packId/lease`).

### J-07: Sync Offline Attempt & Responses
- **Actor:** P-01
- **Flow:** Device regains connectivity → background or foreground sync posts batched `AttemptEvent` payloads with client-generated `event_id`s → server checks entitlement validity (with grace window if pass expired while offline), deduplicates idempotently on `(device_id, event_id)`, persists `Attempt` flagged `UNVERIFIED_OFFLINE`, updates `MasterySnapshot`, and returns acked `event_id`s → client marks events synced in Dexie.
- **Endpoints:** `POST /v1/sync/attempts`.

### J-08: View Pass Readiness Band & Top 3 Weak Modules
- **Actor:** P-01, P-02
- **Flow:** User opens Readiness dashboard → server aggregates `MasterySnapshot` records against active `Blueprint` module weights → computes `ReadinessReport` containing qualitative band (`Not yet`, `Borderline`, or `On track`), top 3 lowest-weighted-gap blueprint modules, and explicit methodology/limitation disclaimer (`BR-008`: no numeric probability).
- **Endpoints:** `GET /v1/readiness/me`.

### J-09: Use AI Tutor with Optional Amharic Concept-Translation Toggle
- **Actor:** P-01, P-02 (online only)
- **Flow:** From a question in tutor/review mode (never during a strict timed CBT simulation), user taps "Explain with AI Tutor" (and optionally toggles "Include Amharic Concept Translation") → server checks online auth, free/paid tutor quota (`BR-004`), grounds prompt with question stem, official rationale, and blueprint competency (no raw DB exposure) → streams response via SSE from LLM gateway (`OQ-06`) and records cost/tokens in `TutorUsageLedger`.
- **Endpoints:** `POST /v1/tutor/sessions/:questionId/messages`, `GET /v1/tutor/quota`.

### J-10: Request a Refund
- **Actor:** P-01, P-02, P-06
- **Flow:** Student requests refund on an eligible paid `Order` within the written refund policy window (`BR-006`) → creates `SupportTicket` / `Refund` request (`REQUESTED`) → Ops Admin reviews eligibility (unused/within policy window) and approves → worker/API executes Chapa refund (`OQ-08`), transitions `Order` → `REFUNDED`, `Entitlement` → `REFUNDED` (or `REVOKED`), and writes an immutable `AuditLog`.
- **Endpoints:** `POST /v1/support/tickets`, `POST /v1/admin/refunds`, `GET /v1/admin/orders/:orderId`.

### J-11: Contact Support About a Failed or Pending Payment
- **Actor:** P-01, P-02, P-06
- **Flow:** Student whose Telebirr/CBE Birr balance was debited while order remains `PENDING` submits support ticket with phone, order ID, and payment reference → Ops Admin looks up user, `Order`, `Payment`, and raw `PaymentEvent`s, triggers manual Chapa verify re-check (`POST /v1/admin/orders/:orderId/reverify`), and resolves ticket.
- **Endpoints:** `POST /v1/support/tickets`, `GET /v1/support/tickets/me`, `GET /v1/admin/orders/:orderId`, `POST /v1/admin/orders/:orderId/reverify`, `PATCH /v1/admin/support/tickets/:ticketId`.

### J-12: Group Purchase & Seat Code Redemption
- **Actor:** P-03 (buyer), P-01/P-02 (students)
- **Flow:** Group Admin specifies discipline, exam sitting, quantity `N` (within configured per-purchase cap `BR-005`), and named student roster/labels → creates bulk `Order` (`PENDING`) and pays via Chapa → upon server verification, `GroupPurchase` activates and generates `N` single-use `SeatCode`s → Admin distributes codes → each student redeems their code (`POST /v1/seats/redeem`), binding one `SeatRedemption` and one `ACTIVE` `Entitlement` to their account (`BR-005`). Admin/Ops can revoke unused or abused codes (`REVOKED`).
- **Endpoints:** `POST /v1/seats/group-orders`, `GET /v1/seats/group-orders/:groupPurchaseId`, `POST /v1/seats/redeem`, `POST /v1/admin/seats/:seatCodeId/revoke`.

### J-13: Author, Review, and Publish Exam Content
- **Actor:** P-05, P-06
- **Flow:** SME Author creates or updates a `Question` (stem, KaTeX math, `QuestionOption`s, `Explanation` with optional Amharic concept note, blueprint module tag, provenance/licence metadata) in `DRAFT` status → submits `IN_REVIEW` → Peer Reviewer inspects accuracy, math rendering, and anti-leak provenance, recording a `ContentReview` (`APPROVED` or `CHANGES_REQUESTED`) → Ops/Lead Publisher marks `PUBLISHED`, pre-renders KaTeX HTML/CSS, and triggers an async `pg-boss` job to build/version the encrypted `OfflinePack` for that discipline.
- **Endpoints:** `POST /v1/admin/questions`, `PATCH /v1/admin/questions/:questionId`, `POST /v1/admin/questions/:questionId/reviews`, `POST /v1/admin/questions/:questionId/publish`, `POST /v1/admin/offline-packs/build`.

### J-14: Diaspora Sponsor-a-Student *(v1.1 unless approved)*
- **Actor:** P-04 (sponsor), P-01/P-02 (beneficiary student)
- **Flow:** *(v1.1 candidate)* Diaspora sponsor selects a discipline pass, enters the student's Ethiopian phone number (`+251...`), pays via Chapa international card / FX channel (`OQ-14`) → upon server verification, generates a bound `SeatCode` / direct `Entitlement` and notifies the student via SMS.
- **Endpoints:** `POST /v1/v1_1/sponsor-orders` *(deferred out of v1 active routes; documented as v1.1 candidate in `docs/05`)*.

---

## 4. Functional Requirements (`FR-###`)

| ID | Title | Requirement | Acceptance Criteria (Given / When / Then) |
| --- | --- | --- | --- |
| **FR-001** | Email and Phone Verification | The system shall verify a new learner's email and Ethiopian phone (`+2519XXXXXXXX` / `+2517XXXXXXXX`) before creating an account. It sends a 6-digit email code first, then sends a 6-digit SMS code only after email verification; each code has a configurable TTL (default 5 min). | **Given** valid, unused phone and email values below rate limits, **When** the learner completes both code checks, **Then** the server creates the account with `emailVerifiedAt` set and does not create a session or account if either challenge is missing, invalid, expired, or already used. |
| **FR-002** | OTP Verification, Password Auth & Single-Device Binding | The system shall verify submitted OTPs against the hashed challenge (max 5 attempts) to set/reset a scrypt-hashed password, allow returning sign-in via `POST /v1/auth/login` (phone + password) strictly on the single active `Device` (`maxActiveDevices = 1`), and support explicit device transfer via OTP (max once every 30 days), issuing a short-lived access JWT (15 min) + rotating refresh token bound to `Device`. | **Given** 5 consecutive failed OTP attempts on a challenge, **When** a 6th verification attempt is made, **Then** the server rejects the request with `429`/`423`, invalidates the challenge, and logs a throttled security event. **Given** an account with an active device, **When** another device attempts password login or OTP verification without a valid 30-day-eligible `transferDevice` confirmation, **Then** the server rejects with `403`. |
| **FR-003** | Profile Discipline & Institution Selection | The system shall allow authenticated students to select their `Discipline` and `Institution` (public or private) and inspect active `ExamSitting` dates. | **Given** an authenticated student, **When** they update their discipline to an active launch discipline, **Then** `User.discipline_id` is saved and mock/readiness endpoints filter to that discipline. |
| **FR-004** | Free Trial and Season Pass Enforcement | The system shall grant every account exactly one lifetime full timed mock and one lifetime full mock in Practice Mode at zero cost, tracking usage server-side (`BR-004`). | **Given** a user without an `ACTIVE` pass, **When** they start an eligible timed mock or full-mock practice trial, **Then** that mode's quota is consumed once (resuming its in-progress attempt does not consume another); additional timed mocks, full-mock practice, Topic Practice, and non-trial-eligible mocks return `403 ENTITLEMENT_REQUIRED`. |
| **FR-005** | Timed Exam Delivery (Online) | The system shall deliver online mock exam items per active `Attempt` session without exposing the full discipline question bank or pre-sending answer keys during `TIMED` mode. | **Given** an in-progress `TIMED` attempt, **When** the client requests attempt items, **Then** the API returns only the attempt's ordered questions (watermarked per user/session) with `is_correct` and `Explanation` omitted until submission. |
| **FR-006** | Server-Side Exam Timing & Auto-Submit | The system shall record `started_at` and `expires_at` in UTC on the server for every timed attempt and reject late responses beyond a small network grace window (e.g., 30s). | **Given** a timed attempt whose `expires_at + 30s` has elapsed, **When** a late response or manual submit arrives, **Then** the server locks the attempt (`EXPIRED_SUBMITTED`), scores saved responses, and denies further edits. |
| **FR-007** | Exam Scoring & Review Mode | The system shall score submitted attempts deterministically against the versioned `QuestionOption.is_correct` snapshot, evaluate pass/fail against `ExamSitting.pass_mark_percent` (default 50%: `>= 50%` Passed, `< 50%` Failed), and unlock per-question `Correct`/`Wrong` status, explanations, and module breakdown post-submit (or immediately per question in `TUTOR` Practice Mode). | **Given** a submitted attempt (or auto-submitted on timeout), **When** `GET /v1/exams/attempts/:attemptId/result` is called, **Then** total score, `passed` boolean (`scorePercent >= passMarkPercent`), per-question `Correct`/`Wrong` + right option + explanation, and per-module breakdown are returned. |
| **FR-008** | Authoritative Order Creation | The system shall create `Order` records in `PENDING` state using only server-looked-up `PriceVersion.amount_minor` in integer ETB minor units (`BR-007`), ignoring any client-supplied price, and shall reject checkout if the user's department has no published mock exams. | **Given** an active `Product` and `PriceVersion` for an upcoming `ExamSitting` and at least one published mock exam for the user's department, **When** `POST /v1/orders` is called with a tampered price field, **Then** the server ignores the client price, uses `PriceVersion.amount_minor`, and returns `201` with a `PENDING` order. If no mock exam is published, it returns `403` with reason `NO_EXAMS_AVAILABLE` and creates no order. |
| **FR-009** | Chapa Checkout Initialization | The system shall generate a unique `tx_ref`, persist a `Payment` (`INITIATED`), and call Chapa `/transaction/initialize` to return a `checkout_url`. | **Given** a `PENDING` order owned by the user, **When** `POST /v1/payments/chapa/initialize` is called, **Then** a unique `tx_ref` is persisted and the Chapa checkout URL is returned (idempotently returning the active checkout URL on duplicate taps within validity). |
| **FR-010** | Chapa Webhook Ingestion & Verification | The system shall store every incoming Chapa webhook raw payload in `PaymentEvent`, verify the HMAC-SHA256 signature in constant time, and re-query Chapa's `/transaction/verify/<tx_ref>` endpoint before updating payment state (`BR-002`). | **Given** a webhook request with a valid signature header, **When** received, **Then** the raw event is persisted before returning `200`, Chapa verify is called server-side, and if `tx_ref`, `amount`, `currency`, and `status` match, `Payment`, `Order`, and `Entitlement` transition atomically in one DB transaction. |
| **FR-011** | Order & Entitlement Status Polling | The system shall expose `GET /v1/orders/:orderId` and `GET /v1/entitlements/me` so clients never rely on redirect query parameters to assume activation (`BR-002`). | **Given** a user redirected back from Chapa before webhook arrival, **When** the client polls order status, **Then** the UI shows `pending-payment` until server verification completes and transitions the entitlement to `ACTIVE`. |
| **FR-012** | Payment Reconciliation Worker | The system shall run a scheduled `pg-boss` job to re-verify `PENDING` orders older than 5 minutes against Chapa, expire stale `PENDING` orders after 24 hours, and alert ops on amount/status mismatches. | **Given** a `PENDING` order with no webhook after 5 minutes whose Chapa verify returns `success`, **When** the reconciliation job runs, **Then** the job grants the `ACTIVE` entitlement idempotently and increments reconciliation recovery metrics. |
| **FR-013** | Exam-Season Validity & Expiry | The system shall derive `Entitlement.valid_from` and `valid_until` from `ExamSitting` and evaluate expiry against server UTC time (`BR-003`). | **Given** an `ACTIVE` entitlement whose `valid_until < NOW()`, **When** the user opens a gated endpoint or syncs, **Then** the server transitions the entitlement to `EXPIRED` and denies new paid features. |
| **FR-014** | Paid Offline Pack Manifest & Lease | The system shall issue versioned encrypted `OfflinePack` download URLs and per-device, short-lived decryption keys exclusively to users with an `ACTIVE` entitlement (`BR-004`). | **Given** a free-tier user (or expired pass), **When** `POST /v1/offline/packs/:packId/lease` is called, **Then** the server returns `403 ENTITLEMENT_REQUIRED` and issues no pack key. |
| **FR-015** | Dorm Mode Offline Exam & Tamper Check | The system shall permit paid users to sit cached packs offline while checking `server_valid_until`, monotonic elapsed time, and a max offline lease window (7 days) to detect device clock tampering. | **Given** an offline user whose device clock is rolled back before `last_seen_monotonic_utc`, **When** the app opens an offline pack, **Then** the client flags clock inconsistency, blocks new offline attempts, and prompts online re-sync. |
| **FR-016** | Idempotent Attempt Event Sync | The system shall accept batched `AttemptEvent` payloads with client-generated UUIDs (`event_id`), deduplicate cleanly, validate offline pass window (including a 24h post-expiry sync grace for attempts started before `valid_until`), and tag offline attempts as `UNVERIFIED_OFFLINE`. | **Given** duplicate or out-of-order sync requests for the same `(device_id, event_id)`, **When** `POST /v1/sync/attempts` is called, **Then** the server applies each event once, returns all acked `event_id`s, and never creates duplicate `Attempt` or `MasterySnapshot` rows. |
| **FR-017** | Blueprint-Weighted Pass Readiness | The system shall compute a `ReadinessReport` weighting module mastery by the active `Blueprint` weights, displaying a qualitative band (`Not yet`, `Borderline`, `On track`), top 3 weak modules, and method/limitations (`BR-008`). | **Given** a student with scored attempts in a discipline, **When** `GET /v1/readiness/me` is called, **Then** the response includes the qualitative band, top 3 weak modules, minimum sample caveat, and zero numeric pass probability. |
| **FR-018** | Online AI Tutor with Amharic Toggle | The system shall stream step-by-step explanations grounded in the question's stem, options, and approved rationale, with an optional Amharic concept-translation toggle, enforcing free and paid daily/season quotas (`BR-004`). | **Given** an online student on a question review screen within their tutor quota, **When** they request an explanation with `include_amharic: true`, **Then** the server streams the grounded explanation + Amharic concept glosses and logs token/cost usage to `TutorUsageLedger`. |
| **FR-019** | AI Tutor Offline & Timed-Mode Guard | The system shall disable the AI Tutor whenever the device is offline or inside an active `TIMED` exam attempt. | **Given** a student sitting an exam in `TIMED` mode or offline in Dorm Mode, **When** viewing a question, **Then** the AI Tutor button is hidden/disabled with an explanatory state when offline. |
| **FR-020** | Group Purchase & Bounded Seat Generation | The system shall allow group buyers to purchase `N` seats (bounded by `max_seats_per_order`, e.g., 200) with named recipient metadata; upon Chapa verification, generate `N` single-use hashed `SeatCode`s (`BR-005`). | **Given** a verified paid `GroupPurchase` for 25 seats, **When** payment succeeds, **Then** 25 unique single-use `SeatCode`s are created in `ACTIVE` status and retrievable by the buyer. |
| **FR-021** | Single-Use Seat Code Redemption & Abuse Revocation | The system shall bind a valid `SeatCode` to one user account atomically (`SELECT ... FOR UPDATE`), creating one `SeatRedemption` and one `ACTIVE` `Entitlement`, and allow ops to revoke codes on abuse (`BR-005`). | **Given** an already redeemed or `REVOKED` seat code, **When** a second user attempts to redeem it, **Then** the server returns `409 SEAT_ALREADY_REDEEMED` or `403 SEAT_REVOKED` without creating an entitlement. |
| **FR-022** | Refunds & Audit Logging | The system shall allow Ops Admins to process policy-eligible refunds (`BR-006`), transitioning `Order` → `REFUNDED` and linked `Entitlement`(s) → `REFUNDED`, while writing immutable `AuditLog` entries. | **Given** an approved refund for a paid order, **When** `POST /v1/admin/refunds` succeeds with Chapa, **Then** `Refund`, `Order`, `Entitlement`, and `AuditLog` update atomically and offline pack leases are invalidated on next check. |
| **FR-023** | Support Tickets & Payment Re-Verify | The system shall allow students to open support tickets linked to an `Order` or `Attempt`, and allow Ops Admins to inspect raw `PaymentEvent` logs and trigger manual Chapa re-verification. | **Given** a student ticket for a `PENDING` order, **When** Ops Admin clicks re-verify (`POST /v1/admin/orders/:orderId/reverify`), **Then** the server queries Chapa directly and reconciles the order or records the verified failure reason. |
| **FR-024** | Content Authoring, Review & Versioning | The system shall enforce a strict workflow (`DRAFT` → `IN_REVIEW` → `APPROVED` → `PUBLISHED` / `ARCHIVED`) requiring a reviewer other than the author (`ContentReview`) and verified provenance/licence status before learner exposure. | **Given** a question in `DRAFT` or `UNVERIFIED_LICENCE` state, **When** mock composition or pack build runs, **Then** the item is excluded; only `PUBLISHED` items with `APPROVED` review reach learners. |
| **FR-025** | Admin Pricing & Exam Sitting Calendar | The system shall allow Ops Admins to manage `ExamSitting` dates, configurable pass marks, and versioned `PriceVersion`s without altering historical `Order` amounts (`BR-007`). | **Given** a new `PriceVersion` activated today, **When** historical orders are queried, **Then** past orders retain their original `PriceVersion` and `amount_minor`. |
| **FR-026** | Service Worker Safe Update | The system shall detect Workbox service worker updates and prompt the user to reload, strictly deferring prompts and reloads while an exam `Attempt` is in progress. | **Given** a new SW version installs while a student is on question 45 of a timed mock, **When** the SW enters `waiting` state, **Then** no reload or banner interrupts the attempt; the update prompt appears only after exam submission. |
| **FR-027** | Data-Saver Mode | The system shall provide an explicit Data-Saver toggle (defaulting to ON when `navigator.connection.saveData === true`) that suppresses image and video downloads and renders lightweight alt-text placeholders with an on-demand "Load image" button. | **Given** Data-Saver mode is enabled, **When** a question containing a diagram loads, **Then** the image network request is blocked and an accessible alt-text card with manual load option is shown. |
| **FR-028** | Data Subject Rights & Account Deletion | The system shall provide both an in-app workflow and a standalone public web URL (`/delete-account`) for learners to export personal/learning data and request account erasure/anonymization per Proclamation No. 1321/2024 and Google Play's Account Deletion policy, retaining anonymized statutory tax/payment ledger references where legally mandated. | **Given** a verified deletion request from a learner (in-app or via `/delete-account`), **When** processed, **Then** PII (`PhoneIdentity`, `User` name/phone) is erased/anonymized while legally required invoice/payment records retain non-PII financial identifiers per tax retention rules (`OQ-04`, `OQ-13`). |
| **FR-029** | Google Play TWA & Companion Mode Compliance | When distributed via Google Play Store as a Trusted Web Activity (TWA), the platform shall serve `/.well-known/assetlinks.json` matching Play App Signing SHA-256 fingerprints, display an explicit independent non-EAES/non-MoE affiliation notice, and run in **Companion App Mode (`OQ-15` Option A)**—suppressing all in-app digital purchase/Chapa checkout flows and external checkout links inside the TWA while allowing Seat Code redemption (`POST /v1/seats/redeem`) and consumption of web-purchased passes. | **Given** the Android TWA client opens the PWA, **When** Digital Asset Links verify and TWA mode is active, **Then** the app opens full-screen without a browser URL bar, shows zero in-app purchase buttons/checkout links, and allows full access to free mocks, Seat Code redemption, and web-activated passes. |

---

## 5. Non-Functional Requirements (`NFR-###`)

| ID | Category | Requirement | Verification Target |
| --- | --- | --- | --- |
| **NFR-001** | Target Device Profile | The PWA shall run smoothly on low-end Android devices (2 GB RAM, quad-core Cortex-A53 class, 32 GB storage, Android 10+ Chrome/WebView, 360×800 CSS viewport) over throttled 3G (400 kbps down, 300 ms RTT) and patchy 4G. | E2E & Lighthouse CI on Moto G4 / throttled 3G profile. |
| **NFR-002** | Initial Payload Budget | Initial route download (HTML + statically imported JS/CSS + Latin font subset used by the English shell) shall not exceed **250 KB gzipped**. Exam/review and IndexedDB code shall be separate chunks retained in the offline cache; other routes and Ethiopic/KaTeX fonts shall be fetched on demand and cached after first use. Cold First Contentful Paint (FCP) ≤ 2.5s and Time to Interactive (TTI) ≤ 4.0s on target 3G profile. | Build-manifest budget gate + WebPageTest/Lighthouse on the target 3G profile. |
| **NFR-003** | Runtime Latency Budgets | Question navigation shall take ≤ 100 ms locally (offline/cached) and ≤ 500 ms p95 online; non-LLM API endpoints ≤ 300 ms p95; AI Tutor first streamed token ≤ 2.0 s p95. | RUM metrics + Fastify/k6 load tests. |
| **NFR-004** | Offline Pack Size & Storage | Per-discipline encrypted offline packs shall target ≤ 15 MB (text + pre-rendered KaTeX + compressed SVG/WebP diagrams) and stay within browser IndexedDB quota checks before download. | Pack builder size assertion + storage quota pre-flight check. |
| **NFR-005** | Availability | During active EAES exam-prep seasons (3 months prior to each sitting), core API availability shall target **99.5%** monthly uptime (excluding scheduled maintenance windows). | Uptime probes + synthetic checkout/auth health checks (`OQ-01` host SLA). |
| **NFR-006** | RPO & RTO | Database backups shall achieve **RPO ≤ 15 minutes** (continuous WAL archiving + PITR) and **RTO ≤ 2 hours** for full service restoration. | Quarterly restore drill in staging (`P10`). |
| **NFR-007** | Security & Transport | All traffic shall use TLS 1.2+ (HSTS enabled). Access tokens expire in ≤ 15 min; refresh tokens rotate on every use with reuse detection. CSP blocks inline scripts; CORS restricts origins to app domains. | Automated security scan + penetration test (`P10`). |
| **NFR-008** | Privacy & Log Hygiene | Logs, telemetry, and error reports shall never contain raw OTPs, JWTs, Chapa secrets, decryption keys, or unmasked phone numbers (mask to `+2519****1234`). | Automated log-lint / PII scrubber tests. |
| **NFR-009** | Accessibility (WCAG 2.2 AA) | All UI screens shall meet WCAG 2.2 Level AA: ≥ 4.5:1 contrast for normal text, ≥ 48×48 px touch targets for exam options/buttons, full keyboard navigation, semantic landmarks, and zero CLS during KaTeX math rendering. | axe-core automated checks + manual screen-reader/keyboard audit. |
| **NFR-010** | Language & Script Coverage | Primary UI shall be in English; conceptual tutor/glossary content in Amharic shall render in Unicode Ethiopic script using a verified font (`Noto Sans Ethiopic`) with dedicated line-height (`1.75`) to avoid clipping diacritics. | Visual regression tests on Ethiopic + KaTeX mixed stems. |
| **NFR-011** | Timezone & Calendar Display | Backend timestamps shall be stored in UTC. All user-facing dates and sitting deadlines shall display in `Africa/Addis_Ababa` (EAT, UTC+3). **Calendar decision (`OQ-12`):** v1 displays Gregorian dates in `Africa/Addis_Ababa` as primary (matching Chapa receipts and server UTC timestamps), with a compact secondary Ethiopian (Ge'ez) date label on sitting deadlines and pass expiry cards. | Unit tests on Gregorian + Ge'ez date formatting helpers. |
| **NFR-012** | Data-Saver Compliance | Data-Saver mode shall honor `Save-Data: on` / `navigator.connection.saveData` automatically and allow manual override, cutting non-essential image/video bytes to 0 KB. | E2E network interception test verifying 0 media fetches. |
| **NFR-013** | Observability | The system shall emit structured JSON logs, Prometheus/OpenTelemetry metrics (including payment reconciliation lag and verification mismatches), and privacy-scrubbed RUM Web Vitals. | Observability dashboard smoke test. |

---

## 6. Business Rules (`BR-###`)

### 6.1 Core Rules
- **BR-001 (Pass / Entitlement States & Transitions):**  
  Entitlement states are strictly: `PENDING`, `ACTIVE`, `EXPIRED`, `REFUNDED`, `REVOKED`.  
  Allowed state transitions:
  - `PENDING → ACTIVE`: Only after server-side Chapa `/transaction/verify/<tx_ref>` succeeds (`BR-002`) or a valid `SeatCode` is atomically redeemed (`BR-005`).
  - `PENDING → REVOKED`: Cancelled/abandoned before activation or admin invalidation.
  - `ACTIVE → EXPIRED`: Server UTC time exceeds `Entitlement.valid_until` (`BR-003`).
  - `ACTIVE → REFUNDED`: Ops Admin executes an approved refund (`BR-006`).
  - `ACTIVE → REVOKED`: Fraud, chargeback, seat-code abuse (`BR-005`), or admin enforcement.
  - Terminal states: `EXPIRED`, `REFUNDED`, `REVOKED` (no transitions out; re-purchase creates a new `Order` and new `Entitlement`).
  *(Matching `Order` states: `PENDING → PAID | FAILED | EXPIRED`, `PAID → REFUNDED | DISPUTED`; `Payment` states: `INITIATED → VERIFIED_PAID | FAILED | EXPIRED`, `VERIFIED_PAID → REFUNDED`.)*
- **BR-002 (Server-Verified Activation Only):**  
  An `Entitlement` transitions to `ACTIVE` **only** after the API/worker executes Chapa's server-side verification endpoint (`GET /transaction/verify/<tx_ref>`) and confirms matching `tx_ref`, `amount`, `currency === "ETB"`, and `status === "success"`. A client redirect callback or an unverified webhook payload **never** grants access.
- **BR-003 (Calendar-Driven Validity & Server Time):**  
  Pass `valid_from` and `valid_until` come exclusively from the `exam_sittings` calendar table (`ExamSitting.pass_valid_until`). Expiry is evaluated against server UTC time (offline client leases enforce a bounded grace check and require periodic server re-validation).
- **BR-004 (Free Tier & Tutor Quotas):**  
  - Free tier grants **exactly 1 full timed mock and 1 full mock in untimed Practice Mode per account, lifetime**. Trial attempts are allowed only for mocks marked free-trial eligible; resuming an in-progress attempt does not consume another trial.
  - Additional mock exams, additional full-mock Practice Mode attempts, Quick/Topic Practice, and offline study require an `ACTIVE` Season Pass.
  - Free tier grants **0 offline packs** (Dorm Mode is strictly prohibited for unpaid users).  
  - AI Tutor quota: Free tier receives **5 AI Tutor explanations lifetime** (sufficient to sample quality without abuse); `ACTIVE` Season Pass holders receive **30 AI Tutor explanations per day** (capped to protect LLM unit economics, configurable via `Product` metadata pending `OQ-06`/`OQ-09`).
- **BR-005 (Seat Codes):**  
  Seat codes are single-use, cryptographically random (minimum 10 characters excluding ambiguous `0/O/1/I`), stored hashed + prefix-indexed, bound permanently to one `User` account on redemption, and capped at `max_seats_per_order = 200` per `GroupPurchase` (configurable). Unused or shared/abused codes can be transitioned to `REVOKED` by Ops Admin (revoking both unused codes and any fraudulently linked entitlement with an `AuditLog`).
- **BR-006 (Refund Policy & Audit Trail):**  
  Refunds follow a written policy (e.g., eligible within 48 hours of purchase if `0` offline packs leased and `≤ 1` paid mock started, or upon confirmed duplicate payment; exact policy finalized before launch). Every refund approval, denial, and entitlement revocation generates an immutable `AuditLog` entry with actor ID, timestamp, reason code, and before/after state.
- **BR-007 (Currency & Price Versioning):**  
  All monetary values (`amount_minor`, `fee_minor`, `refund_amount_minor`) are stored and calculated as **integer minor units (santim) in ETB** (e.g., `50000` = `500.00 ETB`). Floating-point arithmetic is prohibited for money. Every price change creates a new `PriceVersion` row; existing orders reference their original `price_version_id`.
- **BR-008 (Pass Readiness Discipline & Limits):**  
  Pass Readiness displays:
  1. A qualitative readiness band: `Not yet`, `Borderline`, or `On track` (computed from blueprint-weighted module accuracy with a minimum attempt threshold, e.g. ≥ 1 completed mock or ≥ 30 blueprint-tagged items).
  2. The **top 3 weak blueprint modules** ranked by weighted score gap below the sitting pass threshold.
  3. A visible explanation of the weighting method, data freshness (flagging `UNVERIFIED_OFFLINE` attempts), and explicit limitation notice.  
  **Prohibition:** Displaying a numeric pass probability (e.g., "78% chance of passing") is strictly forbidden until a statistical validation study and schedule are written and approved (`OQ-11`).

---

## 7. Edge Cases Matrix

| # | Edge Case | Trigger / Condition | Expected System Behavior | Linked IDs |
| --- | --- | --- | --- | --- |
| EC-01 | **Webhook missing after payment** | Student pays via Telebirr/CBE Birr; Chapa webhook fails or delays. | Client polls `GET /v1/orders/:orderId` showing `pending-payment`. `pg-boss` reconciliation job checks `PENDING` orders > 5 min old via Chapa `/transaction/verify/<tx_ref>` and activates entitlement idempotently. User can also tap "Check status" or open support ticket. | `FR-010`, `FR-011`, `FR-012`, `BR-002` |
| EC-02 | **Duplicate taps on Pay / Submit** | Student taps "Pay Now" or "Submit Exam" 3 times on slow 3G. | Checkout init uses an `Idempotency-Key` header per order to return the existing active `checkout_url` without creating duplicate `Order`/`Payment` rows. Exam submit transitions `Attempt` atomically (`WHERE status = 'IN_PROGRESS'`), returning `200` idempotently. | `FR-007`, `FR-009` |
| EC-03 | **Pass expiry during an active attempt** | Student starts a 2-hour mock at 23:00 EAT; `ExamSitting.pass_valid_until` passes at 23:59 EAT. | Server permits completion and scoring of the already-started `Attempt` (`started_at < valid_until`) within the exam's own `expires_at`, then transitions `Entitlement` to `EXPIRED` so no new paid attempt or pack lease can start. | `FR-013`, `BR-003` |
| EC-04 | **Device clock changed (tampering)** | Student sets Android system clock backward by 30 days to extend Dorm Mode. | Client tracks `last_known_server_utc` and `performance.now()` / monotonic uptime delta in IndexedDB. If `device_now < last_known_server_utc - 5 min` or offline lease age > 7 days, Dorm Mode locks offline attempts and requires online re-sync. | `FR-015`, `NFR-011` |
| EC-05 | **Offline attempt followed by expiry** | Student sits a Dorm Mode exam legitimately before `valid_until`, remains offline past `valid_until`, then reconnects. | Sync accepts the `Attempt` if `client_started_at <= entitlement.valid_until` AND sync arrives within a 24-hour post-expiry sync grace window; flags attempt `UNVERIFIED_OFFLINE` in analytics. | `FR-016`, `BR-003` |
| EC-06 | **Content version changed while offline** | SME updates/fixes a question (`v1` → `v2`) and publishes a new pack while student holds cached `v1` pack. | `AttemptResponse` and `OfflinePack` store `question_version` and `pack_version`. Server scores/records responses against the `question_version` the student actually saw; client notifies user of pack update after attempt finishes. | `FR-014`, `FR-024` |
| EC-07 | **OTP not delivered** | Email or regional SMS delivery is delayed or fails. | UI shows a 60-second resend countdown for the selected channel, allows retry within the shared 3 requests / 15 min limit, and provides a clear support link without resetting form state. | `FR-001`, `FR-002`, `OQ-05` |
| EC-08 | **Refund after activation** | Student receives a refund after downloading an offline pack. | Ops approves `Refund` → `Order` & `Entitlement` become `REFUNDED`; server revokes active pack leases. On next online check or sync, client wipes local encrypted pack blobs and keys from IndexedDB. | `FR-022`, `BR-001`, `BR-006` |
| EC-09 | **Seat code shared beyond its seat** | A code from a group purchase is posted in a student group chat. | First atomic redemption binds the `SeatCode` to User A (`409` for User B..Z). If User A reports theft before use or Ops detects abuse/scraping, Ops revokes the code/entitlement (`REVOKED`) and issues a replacement if warranted. | `FR-021`, `BR-005` |
| EC-10 | **Provider timeout (Chapa / SMS / LLM)** | Upstream HTTP timeout (> 8s Chapa/SMS, > 15s LLM). | API returns structured `504 UPSTREAM_TIMEOUT` with safe retry guidance. Chapa verify/reconcile retries safely with exponential backoff; LLM tutor degrades gracefully without disrupting exam UI. | `FR-012`, `FR-018`, `NFR-003` |
| EC-11 | **Partial sync failure** | Device loses signal halfway through uploading 120 `AttemptEvent`s. | Events are batched with per-event UUID `event_id`s. Server returns `{ ackedIds: [...], failedIds: [...] }`. Client removes only `ackedIds` from the local outbox and retries the remainder safely. | `FR-016` |
| EC-12 | **Network loss during an online exam** | 3G drops mid-attempt while taking an online mock. | Client keeps the active attempt items in memory/session storage, queues answers locally in Dexie, displays an inline non-blocking `offline` / `reconnecting` badge (never a modal pop-up or reload), and flushes buffered responses once connectivity returns. | `FR-005`, `FR-026` |

---

## 8. Compliance & Regulatory Requirements

> [!IMPORTANT]
> All legal, privacy, and tax interpretations in this section are flagged as **`UNVERIFIED` pending written review by Ethiopian legal counsel and a licensed tax advisor** (`OQ-01`, `OQ-04`, `OQ-13`).

### 8.1 Personal Data Protection Proclamation No. 1321/2024
1. **Personal Data Inventory:**
   - **Identity Data:** Phone number (E.164), optional display name, university/institution, discipline.
   - **Device & Security Data:** Device identifier, user-agent class, IP address (transient rate-limit/audit), hashed OTPs, hashed refresh tokens.
   - **Financial & Transaction Data:** Order IDs, Chapa `tx_ref`, payment channel (Telebirr/CBE Birr), ETB minor amounts, refund records, group buyer contact info. (Exit_Pass stores **no** bank PINs, wallet credentials, or raw card numbers.)
   - **Learning & AI Data:** Attempt responses, scores, readiness bands, AI Tutor prompts (user-initiated question queries).
2. **Lawful Basis & Consent:**
   - Explicit user consent captured at OTP registration (linking concise English/Amharic privacy notice) plus contractual necessity for delivering paid passes and mock exams.
3. **Data Residency & Cross-Border Transfers (`OQ-01`):**
   - Proclamation No. 1321/2024 establishes local-storage duties and strict conditions for cross-border transfers. Engineering defaults to **Option A (in-country hosting)** for personal and payment tables unless legal counsel provides a written opinion authorizing **Option B (offshore hosting under statutory safeguards)** (`docs/03_ARCHITECTURE.md`).
4. **Retention Schedule (Baseline Pending Legal Sign-Off):**
   - `OtpChallenge`: purge 24 hours after expiry.
   - `Session` (expired/revoked): purge after 30 days.
   - Active student account & learning history: retained while account active + 12 months post-last-activity (or upon erasure request).
   - `Order`, `Payment`, `Refund`, `AuditLog` tax/financial records: retained per Ethiopian tax record-keeping statute (reported 10 years, `UNVERIFIED` → `OQ-04`), decoupled from deleted user PII if erased.
5. **Data Subject Rights (`FR-028`):**
   - Right of access/export (JSON download), rectification (profile update), erasure/anonymization, and objection/withdrawal of optional communications.
6. **Breach Notification, DPO & DPIA (`OQ-13`):**
   - Breach process: Detect → Contain → Assess within 24h → Notify Ethiopian Communications Authority (ECA) within statutory **72 hours** (and affected data subjects where high risk exists) per Proclamation No. 1321/2024.
   - **DPO & DPIA Decisions:** Appoint a designated Data Protection Officer / privacy lead and complete a formal Data Protection Impact Assessment (DPIA) covering student exam data, AI Tutor third-party LLM data flows, and offline device storage prior to public launch (`P10`).

### 8.2 Tax, VAT (15%), and E-Invoicing (`OQ-04`)
- Ethiopia's standard **VAT is 15%** (VAT Proclamation No. 1341/2024). Product pricing in `PriceVersion` must explicitly distinguish net amount vs VAT minor units (`tax_minor`) once tax counsel confirms VAT registration status and whether student-facing ETB prices are VAT-inclusive.
- **Ministry of Revenues E-Invoicing Directive No. 1142/2026:** Establishes real-time Electronic Invoice Registration System (EIRS) clearance yielding an Invoice/Receipt Registration Number (IRN/RRN) and QR code. Counsel/tax advisor must determine the company's onboarding schedule (`OQ-04`); `Order` and receipt metadata include reserved fields (`fiscal_irn`, `fiscal_qr_payload`) so EIRS clearance can be integrated cleanly without schema breaking changes.

---

## 9. Traceability Matrix

Every `FR`, `NFR`, and `BR` maps to at least one item in `IMPLEMENTATION_PLAN.md`:

| Requirement ID | Implementation Plan Item(s) |
| --- | --- |
| `FR-001`, `FR-002` | `P1-01`, `P1-02`, `P1-03` |
| `FR-003` | `P1-04`, `P2-01` |
| `FR-004` | `P3-01`, `P4-05` |
| `FR-005`, `FR-006`, `FR-007` | `P3-01`, `P3-02`, `P3-03`, `P3-04` |
| `FR-008`, `FR-009`, `FR-010`, `FR-011`, `FR-012` | `P4-01`, `P4-02`, `P4-03`, `P4-04` |
| `FR-013` | `P4-05`, `P9-02` |
| `FR-014`, `FR-015`, `FR-016` | `P5-02`, `P5-03`, `P5-04`, `P5-05` |
| `FR-017` | `P6-01`, `P6-02`, `P6-03` |
| `FR-018`, `FR-019` | `P7-01`, `P7-02`, `P7-03`, `P7-04` |
| `FR-020`, `FR-021` | `P8-01`, `P8-02`, `P8-03` |
| `FR-022`, `FR-023` | `P9-03`, `P9-04` |
| `FR-024`, `FR-025` | `P2-02`, `P2-03`, `P9-01`, `P9-02` |
| `FR-026` | `P5-01` |
| `FR-027` | `P5-06` |
| `FR-028` | `P1-05`, `P10-05` |
| `FR-029` | `P5-07`, `P10-05` |
| `NFR-001`, `NFR-002`, `NFR-003` | `P0-02`, `P0-03`, `P2-04`, `P10-01` |
| `NFR-004`, `NFR-012` | `P5-02`, `P5-06` |
| `NFR-005`, `NFR-006`, `NFR-013` | `P0-04`, `P0-05`, `P10-06` |
| `NFR-007`, `NFR-008` | `P0-04`, `P1-02`, `P1-03`, `P10-02`, `P10-04` |
| `NFR-009`, `NFR-010` | `P0-02`, `P2-04`, `P3-05`, `P10-03` |
| `NFR-011` | `P2-01`, `P9-02` |
| `BR-001`, `BR-002`, `BR-003` | `P4-01`, `P4-03`, `P4-04`, `P4-05`, `P9-02` |
| `BR-004` | `P4-05`, `P5-02`, `P7-02` |
| `BR-005` | `P8-01`, `P8-02`, `P8-03` |
| `BR-006` | `P9-03` |
| `BR-007` | `P4-01`, `P9-02` |
| `BR-008` | `P6-01`, `P6-02`, `P6-03` |
