-- CreateEnum
CREATE TYPE "OtpChannel" AS ENUM ('SMS', 'EMAIL');

-- AlterTable
ALTER TABLE "otp_challenges" ADD COLUMN     "channel" "OtpChannel" NOT NULL DEFAULT 'SMS',
ADD COLUMN     "purpose" VARCHAR(20) NOT NULL DEFAULT 'signup',
ADD COLUMN     "target_email" VARCHAR(254);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email" VARCHAR(254),
ADD COLUMN     "email_verified_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
