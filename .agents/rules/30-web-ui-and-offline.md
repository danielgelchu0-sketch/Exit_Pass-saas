---
trigger: glob
globs: 'apps/web/**'
description: 'Enforces plain-English learner UI, mobile-first 360px constraints, exam/practice UX, offline Dorm Mode encryption, and 250 KB bundle budget.'
---

# Frontend (`apps/web`) & Offline Dorm Mode Rules

1. **Plain-English Learner UI (`docs/02_DESIGN_SYSTEM.md §8`):**
   - **Never** expose raw API/HTTP error codes or internal jargon (`403 ENTITLEMENT_REQUIRED`, `tx_ref`, `Dorm Mode`, `UNVERIFIED_OFFLINE`, `Blueprint Module`) to learners.
   - Translate all statuses/errors into clear everyday English (e.g., `"Checking your payment..."` -> `"Pass Active"`, `"Needs More Practice"` / `"Almost Ready"` / `"Ready to Pass"`).
2. **Support & Onboarding (`P1-04`, `P4-05`):**
   - Provide static offline `/help` ("How to Use / FAQ") and direct Telegram DM link (`https://t.me/<VITE_SUPPORT_TELEGRAM_HANDLE>`, default `Exit_pass`) on login, nav/footer, `/help`, and `/checkout/status` (with 1-tap copy Order/Payment Reference, no fixed support hours).
   - **Hide** `/help` and Telegram support links during active `TIMED` exam attempts.
3. **Exam & Practice Player (`P3-05`):**
   - `360x800` mobile viewport with zero horizontal overflow; all option rows/touch targets `>= 48px`; 56px top bar; `0ms` animations in `TIMED` mode; KaTeX math containers scroll cleanly with `CLS = 0`.
   - **Exam Mode (`TIMED`):** Hide answers until submit or timer expiry. Result view shows total score, **`Passed`** (`>= 50%` / `passMarkPercent`) or **`Failed`** (`< 50%`), per-question **`Correct` / `Wrong`**, and **`All | Wrong Only | Flagged`** filter tabs.
   - **Practice Mode (`TUTOR`):** Paid pass only, untimed, immediate **`Correct` / `Wrong`** + explanation, optional topic filter.
4. **Offline Dorm Mode & Data-Saver (`P5`):**
   - Cache offline packs **only** for `ACTIVE` paid entitlements (never free tier).
   - Encrypt packs with AES-GCM-256 using short-lived per-device keys (max 7 days, capped at `Entitlement.valid_until`). **Never** store plaintext answer keys or unencrypted exam banks in IndexedDB/Dexie.
   - Enforce monotonic elapsed-time vs `last_known_server_utc` clock-rollback lock (`> 5 min` rollback or `> 7 day` lease).
   - Workbox Service Worker updates must prompt the user to reload and **never** reload silently during an active `IN_PROGRESS` exam.
   - Sync offline attempts idempotently by `(device_id, client_event_id)` and respect Data-Saver mode (block non-essential images until `"Load image"` is tapped).
5. **Bundle Budget Gate:**
   - Every change touching `apps/web` must pass `npm run build && npm run budget` (`<= 250 KB` gzipped initial shell).
