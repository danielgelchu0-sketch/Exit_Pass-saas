# Exit_Pass — Staging/Production Deploy & PostgreSQL PITR Backup Runbook

> **Scope:** v1.0 Solo-Operator MVP (`NFR-001`, `NFR-006`, `docs/03_ARCHITECTURE.md §8`).
> **Never commit `.env` or live vendor keys.** Provision all secrets via the host/cloud secret manager.

---

## 1. Environment Variables & Secrets Checklist

Base configuration is documented in [`.env.example`](../.env.example). Before deploying `staging` or `production`, verify every required secret is provisioned:

| Variable                       | Staging                           | Production                | Notes                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | --------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                     | `production` (or `staging`)       | `production`              | When `NODE_ENV=production`, `apps/api` and `apps/worker` do not fail closed on a missing `CHAPA_SECRET_KEY`; checkout instead returns `PAYMENT_NOT_LIVE_YET` (HTTP 503) and the web renders a friendly notice until a live key is configured. `OFFLINE_PACK_MASTER_KEY` is still required.            |
| `DATABASE_URL`                 | Staging PG 16 DSN                 | Prod PG 16 DSN (SSL)      | Single-region PostgreSQL 16 (`OQ-01`).                                                                                                                                                                                                                                                                |
| `API_PORT`                     | `3000`                            | `3000`                    | Internal listen port behind TLS reverse proxy.                                                                                                                                                                                                                                                        |
| `CORS_ALLOWED_ORIGINS`         | `https://staging.exitpass.et`     | `https://app.exitpass.et` | Exact web origin(s); also governs allowed `returnUrl` origins for Chapa checkout.                                                                                                                                                                                                                     |
| `CSP_CONNECT_SRC`              | `https://api-staging.exitpass.et` | `https://api.exitpass.et` | Allowed `connect-src` targets in Helmet CSP.                                                                                                                                                                                                                                                          |
| `JWT_SECRET`                   | Random ≥32 bytes                  | Random ≥32 bytes          | Distinct per environment; rotate only with planned session rollover.                                                                                                                                                                                                                                  |
| `OTP_HASH_PEPPER`              | Random ≥32 bytes                  | Random ≥32 bytes          | Dedicated secret for HMAC-SHA256 OTP & IP hashing.                                                                                                                                                                                                                                                    |
| `OFFLINE_PACK_MASTER_KEY`      | Random ≥32 bytes                  | Random ≥32 bytes          | Master key wrapping per-device AES-GCM-256 pack CEKs (`EPPK` v1).                                                                                                                                                                                                                                     |
| `OFFLINE_PACK_STORAGE_MODE`    | `s3` (or `local`)                 | `s3`                      | Use S3-compatible object storage in `staging`/`production` with `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.                                                                                                                                                  |
| `CHAPA_BASE_URL`               | `https://api.chapa.co/v1`         | `https://api.chapa.co/v1` | Confirm live merchant host/schedule in Chapa Dashboard (`OQ-08`).                                                                                                                                                                                                                                     |
| `CHAPA_SECRET_KEY`             | `CHASECK_TEST-...`                | `CHASECK-...`             | Chapa test key for staging sandbox; live secret for production. When unset or a placeholder, payments are treated as not live yet (503 `PAYMENT_NOT_LIVE_YET`). Adding a valid live key in Render env vars and restarting the service activates the normal Chapa checkout flow without a code deploy. |
| `PAYMENTS_LAUNCHING_SOON`      | `false`                           | `false`                   | When `"true"`, forces payments into the not-live-yet state even if a `CHAPA_SECRET_KEY` is present. Flip to `"false"` (or remove) once the Chapa merchant is verified.                                                                                                                                |
| `CHAPA_WEBHOOK_SECRET`         | Staging webhook secret            | Prod webhook secret       | Verified via raw-body constant-time HMAC-SHA256 on `Chapa-Signature` / `x-chapa-signature`.                                                                                                                                                                                                           |
| `VITE_SUPPORT_TELEGRAM_HANDLE` | `Exit_pass`                       | `Exit_pass`               | Direct Telegram DM handle rendered on login, shell, `/help`, and checkout status.                                                                                                                                                                                                                     |

> **Open Vendor Gate (`docs/00_OPEN_QUESTIONS.md`):** Live SMS OTP aggregator credentials (`OQ-05`) and live Chapa merchant credentials (`OQ-08`) remain `UNVERIFIED` until provisioned in staging/production.

---

## 2. Deployment Procedure (`staging` & `production`)

### 2.1 Pre-Deploy Verification Gate

Run locally or in CI before promoting a release commit:

```bash
npm ci
npm run lint
npm run format
npm run typecheck
npm test --workspaces --if-present
npm run build
npm run budget
```

`npm run budget` (`scripts/check-bundle-budget.mjs`) must report `PASS` with `apps/web/dist` gzipped initial shell `<= 250 KB`.

### 2.2 Database Migration & Catalog Seed

1. Take a pre-migration snapshot/checkpoint (see Section 3) before applying schema changes to `production`.
2. Apply committed Prisma migrations non-interactively:
   ```bash
   DATABASE_URL="$DATABASE_URL" npx prisma migrate deploy --schema infra/db/schema.prisma
   ```
3. On initial environment bootstrap (or idempotent catalog refresh), run the Wave-1 catalog seed:
   ```bash
   DATABASE_URL="$DATABASE_URL" npm run db:seed
   ```

### 2.3 Service Startup (`api`, `worker`, `web`)

- **API (`apps/api`):**
  ```bash
  node --experimental-strip-types apps/api/src/index.ts
  ```
  Health check: `GET /health` must return HTTP `200` with `{"status":"ok","db":"ok",...}`.
- **Background Worker (`apps/worker`):**
  ```bash
  node --experimental-strip-types apps/worker/src/index.ts
  ```
  Runs `pg-boss` queues on PostgreSQL 16 (payment reconciliation cron every 2 minutes + offline pack build jobs; no Redis required in v1.0).
- **Web PWA (`apps/web`):**
  Build with environment variables baked at build time (`VITE_SUPPORT_TELEGRAM_HANDLE`, and `VITE_API_BASE_URL` if hosted on a separate origin):
  ```bash
  npm run build --workspace=@exit-pass/web
  ```
  Serve `apps/web/dist/` over HTTPS with:
  - `Cache-Control: public, max-age=31536000, immutable` for hashed `/assets/*`
  - `Cache-Control: no-cache` for `index.html`, `sw.js`, and `manifest.webmanifest` so Workbox SW update prompts reach learners reliably
  - SPA history fallback to `index.html` for `/help`, `/login`, `/onboarding`, `/exam`, `/review`, `/checkout`, `/checkout/status`, `/readiness`, `/admin` (excluding `/v1/*` and `/health`, which proxy to `apps/api`)
  - Security headers matching `apps/api`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, and strict CSP (`default-src 'self'; object-src 'none'; frame-ancestors 'none'`).

---

## 3. PostgreSQL 16 PITR Backup & Restore Runbook (`NFR-006`)

**Targets:**

- **RPO ≤ 15 minutes:** Continuous WAL archiving + PITR every ≤ 5–15 minutes (`archive_timeout = 300`).
- **RTO ≤ 2 hours:** Full base backup + WAL replay restoration into a clean PostgreSQL 16 instance.

### 3.1 Continuous WAL Archiving & Base Backup Setup

Configure PostgreSQL 16 (`postgresql.conf`) to ship WAL segments to encrypted object storage (separate bucket/prefix from app media, e.g., `s3://exitpass-pg-backups/wal/`):

```ini
wal_level = replica
archive_mode = on
archive_timeout = 300
archive_command = 'test ! -f /var/backups/pg_wal/%f && cp %p /var/backups/pg_wal/%f'
# In production, replace cp with encrypted upload (e.g., wal-g wal-push %p or aws s3 cp --sse AES256).
```

Schedule automated daily physical base backups (`pg_basebackup` or `wal-g backup-push`) at off-peak Addis Ababa time (`03:00 EAT` / `00:00 UTC`):

```bash
pg_basebackup \
  --pgdata=/var/backups/pg_base/base_$(date -u +%Y%m%dT%H%M%SZ) \
  --format=tar \
  --gzip \
  --checkpoint=fast \
  --wal-method=stream \
  --label="exitpass-daily"
```

Retention policy:

- Daily base backups + continuous WAL segments: **30 days** minimum.
- Also keep encrypted logical dumps (`pg_dump --format=custom`) prior to every schema migration.

### 3.2 Point-In-Time Recovery (PITR) Restore Procedure

1. **Stop writes** to the damaged cluster or spin up a fresh PostgreSQL 16 restore host (do not overwrite the last known good backup archive).
2. **Extract the latest base backup** created _before_ the target recovery timestamp:
   ```bash
   systemctl stop postgresql
   rm -rf /var/lib/postgresql/16/main/*
   tar -xzf /var/backups/pg_base/base_<TIMESTAMP>/base.tar.gz -C /var/lib/postgresql/16/main/
   tar -xzf /var/backups/pg_base/base_<TIMESTAMP>/pg_wal.tar.gz -C /var/lib/postgresql/16/main/pg_wal/
   chown -R postgres:postgres /var/lib/postgresql/16/main
   chmod 700 /var/lib/postgresql/16/main
   ```
3. **Configure PITR target** in `/var/lib/postgresql/16/main/postgresql.auto.conf` and create the recovery signal file:
   ```ini
   restore_command = 'cp /var/backups/pg_wal/%f %p'
   recovery_target_time = '2026-12-13 11:45:00+00'
   recovery_target_action = 'promote'
   ```
   ```bash
   touch /var/lib/postgresql/16/main/recovery.signal
   ```
4. **Start PostgreSQL and verify replay:**
   ```bash
   systemctl start postgresql
   psql -U postgres -c "SELECT pg_is_in_recovery(), now();"
   ```
   Confirm `pg_is_in_recovery()` becomes `false` after WAL replay completes.
5. **Verify data integrity** (row counts on `users`, `orders`, `payments`, `entitlements`, `exam_attempts`, `questions`, plus `prisma migrate status`).
6. **Re-enable `apps/api` and `apps/worker`**, verify `GET /health`, and trigger payment reconciliation for any orders created near the restore boundary so Chapa-verified payments are reconciled idempotently.

### 3.3 Quarterly Restore Drill Checklist (RPO/RTO Verification)

- [ ] Restore latest production/staging base backup + WAL to an isolated staging PG 16 instance.
- [ ] Record wall-clock start and completion timestamps (`RTO <= 120 minutes`) and latest replayed transaction timestamp (`RPO <= 15 minutes`).
- [ ] Run `npx prisma migrate status --schema infra/db/schema.prisma` and `GET /health`.
- [ ] Record drill outcome, operator, and any remediation notes in ops log; destroy temporary drill volume after verification.

---

## 4. Staging Smoke Test, Chapa Sandbox & `360×800` Mobile Chrome Verification

### 4.1 Automated Staging API + Web Smoke Script

Once staging (`API_BASE_URL`, `WEB_BASE_URL`, staging Postgres, and Chapa sandbox `CHASECK_TEST-*`) is running, execute:

```bash
API_BASE_URL="https://api-staging.exitpass.et" \
WEB_BASE_URL="https://staging.exitpass.et" \
SMOKE_PHONE="0911234567" \
SMOKE_OTP_CODE="<staging_otp_from_log_or_sms>" \
node scripts/staging-smoke.mjs
```

If `SMOKE_RUN_CHAPA_INIT=true` is passed (with a seeded launched discipline + active `SEASON_PASS` product), the script also exercises `POST /v1/orders` and `POST /v1/payments/chapa/initialize` against the staging Chapa sandbox and prints the sandbox `checkoutUrl` + `txRef` for manual Telebirr/CBE Birr sandbox completion.

### 4.2 `360×800` Mobile Chrome Viewport & `docs/02 §8` Manual QA Matrix

Verify the following in Chrome DevTools Device Mode (`360×800`, 3G throttling optional) against staging:

1. **Login (`/login`) & `/help`:**
   - No horizontal scrollbar (`document.documentElement.scrollWidth <= 360`).
   - `How to Use & FAQ` button and `Help on Telegram (@Exit_pass)` (`https://t.me/Exit_pass`) visible and `>= 48px` tall.
   - `/help` renders offline-cached 4-step guide, Exam vs Practice Mode + 50% rule, 5 FAQs, and `Message @Exit_pass on Telegram`.
2. **2 Free Timed Mocks & Review:**
   - Complete mock #1 (`>= 50%` → **`Passed`**) and mock #2 (`< 50%` → **`Failed`**) on `360×800`.
   - Verify fixed 56px top bar, `0ms` animations (`data-exam-mode="timed"`), `>= 48px` answer rows, horizontal math/table containment (`.ep-math-block`, `.ep-table-scroll`), and **zero `/help` or Telegram links** during active `TIMED` exams.
   - Post-exam review shows **`All` | `Wrong Only` | `Flagged`**, **`Correct`** / **`Wrong`**, and explanations.
3. **Paywall & Chapa Sandbox Checkout:**
   - 3rd mock shows plain-English Season Pass prompt (never `403 ENTITLEMENT_REQUIRED`).
   - Checkout initializes Chapa sandbox; `/checkout/status` shows **`Checking your payment…`**, 1-tap copy **`Payment Reference`**, and **`Contact Support on Telegram (@Exit_pass)`**, transitioning to **`Pass Active`** after webhook/verify.
4. **Offline Study, Sync & Readiness:**
   - Download department pack (encrypted `EPPK` v1, zero plaintext answer keys in IndexedDB), toggle offline, complete a `TIMED` mock (`Taken offline`) and `TUTOR` **Topic** practice, reconnect, verify automatic sync, and check `/readiness` (`Needs More Practice` / `Almost Ready` / `Ready to Pass`) with zero horizontal overflow at `360px`.
