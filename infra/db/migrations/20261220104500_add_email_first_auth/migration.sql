-- Email-first authentication: store password hash and optional unverified contact phone on users,
-- and make otp_challenges.e164_phone nullable for email-only OTP verification.

-- AlterTable
ALTER TABLE "users"
ADD COLUMN "password_hash" VARCHAR(255),
ADD COLUMN "contact_phone" VARCHAR(20);

-- Backfill password hashes from existing phone_identities for seamless legacy login compatibility.
UPDATE "users" AS u
SET "password_hash" = p."password_hash"
FROM "phone_identities" AS p
WHERE p."user_id" = u."id"
  AND u."password_hash" IS NULL
  AND p."password_hash" IS NOT NULL;

-- AlterTable
ALTER TABLE "otp_challenges"
ALTER COLUMN "e164_phone" DROP NOT NULL,
ALTER COLUMN "channel" SET DEFAULT 'EMAIL';

-- CreateIndex
CREATE INDEX "otp_challenges_target_email_created_at_idx" ON "otp_challenges"("target_email", "created_at");
