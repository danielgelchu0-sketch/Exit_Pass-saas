-- AlterTable
ALTER TABLE "phone_identities" ADD COLUMN     "password_hash" VARCHAR(255);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_device_switch_at" TIMESTAMPTZ(3);
