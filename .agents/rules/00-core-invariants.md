---
trigger: always_on
---

# Core Engineering & Security Invariants

1. **TypeScript Strictness:**
   - `"strict": true` and `"noUncheckedIndexedAccess": true` across all workspaces.
   - **Zero `any`** anywhere (`@typescript-eslint/no-explicit-any` is `error`). Use `unknown` + Zod/type guards.
   - Declare **explicit return types** on all exported functions, Fastify route handlers, and service methods.
2. **Money & Time Representation:**
   - **Money:** Always integer ETB minor units (`Int` santim, e.g. `29900` = `299.00 ETB`). Never use `Float` or decimal floating arithmetic.
   - **Time:** Store all database timestamps in UTC `TIMESTAMPTZ`. Format learner-facing dates in `Africa/Addis_Ababa` (with optional compact secondary Ge'ez calendar label where specified).
3. **Secrets & PII Safety:**
   - Never log secrets, API keys, JWTs, refresh tokens, OTP codes, AES decryption keys, or unmasked phone numbers (mask as `+2519****1234` via the redacting logger).
   - Never commit `.env`, sandbox/live credentials, or `dist/` build artifacts. Commit only `.env.example`.
4. **Co-located Tests & Evidence:**
   - Every non-trivial module must have a co-located `*.test.ts` file beside it (run via `node --test --experimental-strip-types`).
   - Never guess or extrapolate test results—run the verification suite and report only observed output.
5. **Single-Operator Mode (v1.0):**
   - Only `SUPER_ADMIN` / `OPS_ADMIN` operate the admin console. Do not build `CONTENT_AUTHOR` / `CONTENT_REVIEWER` peer-review separation or `GROUP_ADMIN` workflows in v1.0.
