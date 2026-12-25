-- Email-only authentication: retain the optional support/receipt contact phone on users
-- and remove the legacy phone identity/OTP phone fields.

-- Preserve legacy phone numbers as optional contact data before dropping phone identities.
UPDATE "users" AS u
SET "contact_phone" = p."e164_phone"
FROM "phone_identities" AS p
WHERE p."user_id" = u."id"
  AND u."contact_phone" IS NULL;

DROP TABLE "phone_identities";

ALTER TABLE "otp_challenges"
DROP COLUMN "e164_phone";