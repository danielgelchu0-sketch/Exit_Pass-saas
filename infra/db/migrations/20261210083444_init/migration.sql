-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('LEARNER', 'GROUP_ADMIN', 'CONTENT_AUTHOR', 'CONTENT_REVIEWER', 'OPS_ADMIN', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ERASED');

-- CreateEnum
CREATE TYPE "InstitutionType" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LicenceStatus" AS ENUM ('UNVERIFIED', 'ORIGINAL_OWNED', 'LICENSED_PARTNER', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AttemptMode" AS ENUM ('TIMED', 'TUTOR');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED_SUBMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttemptVerificationStatus" AS ENUM ('VERIFIED_ONLINE', 'UNVERIFIED_OFFLINE');

-- CreateEnum
CREATE TYPE "ReadinessBand" AS ENUM ('NOT_YET', 'BORDERLINE', 'ON_TRACK');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('SEASON_PASS', 'GROUP_SEAT_PACK');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('CHAPA');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('INITIATED', 'VERIFIED_PAID', 'FAILED', 'EXPIRED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'REFUNDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EntitlementSourceType" AS ENUM ('DIRECT_ORDER', 'SEAT_REDEMPTION');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "SeatCodeStatus" AS ENUM ('ACTIVE', 'REDEEMED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SupportTicketCategory" AS ENUM ('PAYMENT_ISSUE', 'REFUND_REQUEST', 'OTP_ACCESS', 'CONTENT_REPORT', 'DATA_RIGHTS', 'OTHER');

-- CreateEnum
CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "OfflinePackStatus" AS ENUM ('BUILDING', 'READY', 'DEPRECATED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'LEARNER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "display_name" VARCHAR(120),
    "discipline_id" UUID,
    "institution_id" UUID,
    "free_mocks_used" INTEGER NOT NULL DEFAULT 0,
    "free_tutor_used" INTEGER NOT NULL DEFAULT 0,
    "data_saver_pref" BOOLEAN NOT NULL DEFAULT false,
    "consent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "e164_phone" VARCHAR(20) NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "phone_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL,
    "e164_phone" VARCHAR(20) NOT NULL,
    "code_hash" VARCHAR(128) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "request_ip_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_fingerprint" VARCHAR(128) NOT NULL,
    "platform_label" VARCHAR(80),
    "public_key_jwk" JSONB,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "token_family_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institutions" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "short_code" VARCHAR(24),
    "type" "InstitutionType" NOT NULL,
    "region" VARCHAR(80),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplines" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "amharic_name" VARCHAR(160),
    "is_launched" BOOLEAN NOT NULL DEFAULT false,
    "exam_question_count" INTEGER,
    "exam_duration_minutes" INTEGER,
    "permitted_aids_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_sittings" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "exam_window_start" TIMESTAMPTZ(3) NOT NULL,
    "exam_window_end" TIMESTAMPTZ(3) NOT NULL,
    "pass_valid_from" TIMESTAMPTZ(3) NOT NULL,
    "pass_valid_until" TIMESTAMPTZ(3) NOT NULL,
    "pass_mark_percent" INTEGER NOT NULL DEFAULT 50,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_sittings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blueprints" (
    "id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "source_ref" VARCHAR(255) NOT NULL,
    "review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blueprints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blueprint_modules" (
    "id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "amharic_title" VARCHAR(160),
    "weight_percent" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "blueprint_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "blueprint_module_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "stem_markdown" TEXT NOT NULL,
    "stem_rendered_html" TEXT,
    "media_object_key" VARCHAR(255),
    "media_alt_text" VARCHAR(255),
    "provenance_note" TEXT NOT NULL,
    "licence_status" "LicenceStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_options" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "option_index" INTEGER NOT NULL,
    "label" VARCHAR(8) NOT NULL,
    "body_markdown" TEXT NOT NULL,
    "body_rendered_html" TEXT,
    "is_correct" BOOLEAN NOT NULL,

    CONSTRAINT "question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "explanations" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "rationale_markdown" TEXT NOT NULL,
    "rationale_html" TEXT,
    "amharic_concept_notes" TEXT,
    "amharic_review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "explanations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_reviews" (
    "id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_exams" (
    "id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "is_free_eligible" BOOLEAN NOT NULL DEFAULT false,
    "duration_minutes" INTEGER NOT NULL,
    "question_count" INTEGER NOT NULL,
    "review_status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mock_exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_exam_items" (
    "id" UUID NOT NULL,
    "mock_exam_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "mock_exam_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "mock_exam_id" UUID,
    "mode" "AttemptMode" NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "verification_status" "AttemptVerificationStatus" NOT NULL DEFAULT 'VERIFIED_ONLINE',
    "is_free_quota_counted" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "submitted_at" TIMESTAMPTZ(3),
    "score_correct" INTEGER,
    "score_total" INTEGER,
    "score_percent" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempt_responses" (
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "question_version" INTEGER NOT NULL,
    "selected_option_id" UUID,
    "is_flagged" BOOLEAN NOT NULL DEFAULT false,
    "is_correct" BOOLEAN,
    "time_spent_seconds" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attempt_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempt_events" (
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "client_event_id" UUID NOT NULL,
    "event_type" VARCHAR(48) NOT NULL,
    "payload_json" JSONB NOT NULL,
    "client_occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempt_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_packs" (
    "id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "pack_version" INTEGER NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "sha256_checksum" VARCHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "question_count" INTEGER NOT NULL,
    "status" "OfflinePackStatus" NOT NULL DEFAULT 'BUILDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offline_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_pack_leases" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "offline_pack_id" UUID NOT NULL,
    "entitlement_id" UUID NOT NULL,
    "wrapped_cek" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offline_pack_leases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mastery_snapshots" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "blueprint_module_id" UUID NOT NULL,
    "answered_count" INTEGER NOT NULL,
    "correct_count" INTEGER NOT NULL,
    "accuracy_percent" INTEGER NOT NULL,
    "includes_offline" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mastery_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "readiness_reports" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "band" "ReadinessBand" NOT NULL,
    "weighted_score_band" INTEGER NOT NULL,
    "weak_modules_json" JSONB NOT NULL,
    "includes_offline" BOOLEAN NOT NULL DEFAULT false,
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "readiness_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "type" "ProductType" NOT NULL,
    "discipline_id" UUID,
    "exam_sitting_id" UUID NOT NULL,
    "daily_tutor_cap" INTEGER NOT NULL DEFAULT 30,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_versions" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "amount_minor" INTEGER NOT NULL,
    "tax_minor" INTEGER NOT NULL DEFAULT 0,
    "is_tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMPTZ(3) NOT NULL,
    "effective_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "price_version_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "total_amount_minor" INTEGER NOT NULL,
    "tax_amount_minor" INTEGER NOT NULL DEFAULT 0,
    "fiscal_irn" VARCHAR(128),
    "fiscal_qr_payload" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" VARCHAR(128),
    "paid_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'CHAPA',
    "tx_ref" VARCHAR(80) NOT NULL,
    "provider_ref" VARCHAR(120),
    "checkout_url" TEXT,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "expected_amount_minor" INTEGER NOT NULL,
    "verified_amount_minor" INTEGER,
    "payment_channel" VARCHAR(48),
    "status" "PaymentStatus" NOT NULL DEFAULT 'INITIATED',
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "payment_id" UUID,
    "tx_ref" VARCHAR(80),
    "event_type" VARCHAR(64) NOT NULL,
    "raw_headers_json" JSONB NOT NULL,
    "raw_body_text" TEXT NOT NULL,
    "signature_valid" BOOLEAN NOT NULL,
    "processed_at" TIMESTAMPTZ(3),
    "processing_error" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "exam_sitting_id" UUID NOT NULL,
    "source_type" "EntitlementSourceType" NOT NULL,
    "source_order_id" UUID,
    "status" "EntitlementStatus" NOT NULL DEFAULT 'PENDING',
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "revoked_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "processed_by_id" UUID,
    "refund_amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "reason" TEXT NOT NULL,
    "provider_refund_ref" VARCHAR(120),
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_purchases" (
    "id" UUID NOT NULL,
    "buyer_user_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "discipline_id" UUID NOT NULL,
    "exam_sitting_id" UUID NOT NULL,
    "organization_name" VARCHAR(160) NOT NULL,
    "seat_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_codes" (
    "id" UUID NOT NULL,
    "group_purchase_id" UUID NOT NULL,
    "exam_sitting_id" UUID NOT NULL,
    "code_hash" VARCHAR(128) NOT NULL,
    "code_hint" VARCHAR(16) NOT NULL,
    "assigned_label" VARCHAR(120),
    "status" "SeatCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "revoked_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seat_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_redemptions" (
    "id" UUID NOT NULL,
    "seat_code_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "entitlement_id" UUID NOT NULL,
    "redeemed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seat_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutor_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "include_amharic" BOOLEAN NOT NULL DEFAULT false,
    "provider_name" VARCHAR(64) NOT NULL,
    "model_name" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutor_usage_ledger" (
    "id" UUID NOT NULL,
    "tutor_session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "estimated_cost_minor" INTEGER NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_usage_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "order_id" UUID,
    "category" "SupportTicketCategory" NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "target_type" VARCHAR(64) NOT NULL,
    "target_id" VARCHAR(64) NOT NULL,
    "reason" TEXT,
    "before_json" JSONB,
    "after_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_discipline_id_idx" ON "users"("discipline_id");

-- CreateIndex
CREATE INDEX "users_institution_id_idx" ON "users"("institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "phone_identities_user_id_key" ON "phone_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "phone_identities_e164_phone_key" ON "phone_identities"("e164_phone");

-- CreateIndex
CREATE INDEX "otp_challenges_e164_phone_created_at_idx" ON "otp_challenges"("e164_phone", "created_at");

-- CreateIndex
CREATE INDEX "otp_challenges_expires_at_idx" ON "otp_challenges"("expires_at");

-- CreateIndex
CREATE INDEX "devices_user_id_idx" ON "devices"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_user_id_device_fingerprint_key" ON "devices"("user_id", "device_fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_device_id_idx" ON "sessions"("device_id");

-- CreateIndex
CREATE INDEX "sessions_token_family_id_idx" ON "sessions"("token_family_id");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_name_key" ON "institutions"("name");

-- CreateIndex
CREATE UNIQUE INDEX "disciplines_code_key" ON "disciplines"("code");

-- CreateIndex
CREATE UNIQUE INDEX "exam_sittings_code_key" ON "exam_sittings"("code");

-- CreateIndex
CREATE INDEX "blueprints_discipline_id_idx" ON "blueprints"("discipline_id");

-- CreateIndex
CREATE UNIQUE INDEX "blueprints_discipline_id_version_number_key" ON "blueprints"("discipline_id", "version_number");

-- CreateIndex
CREATE INDEX "blueprint_modules_blueprint_id_idx" ON "blueprint_modules"("blueprint_id");

-- CreateIndex
CREATE UNIQUE INDEX "blueprint_modules_blueprint_id_code_key" ON "blueprint_modules"("blueprint_id", "code");

-- CreateIndex
CREATE INDEX "questions_discipline_id_idx" ON "questions"("discipline_id");

-- CreateIndex
CREATE INDEX "questions_blueprint_module_id_idx" ON "questions"("blueprint_module_id");

-- CreateIndex
CREATE INDEX "questions_author_id_idx" ON "questions"("author_id");

-- CreateIndex
CREATE INDEX "questions_review_status_licence_status_idx" ON "questions"("review_status", "licence_status");

-- CreateIndex
CREATE INDEX "question_options_question_id_idx" ON "question_options"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "question_options_question_id_option_index_key" ON "question_options"("question_id", "option_index");

-- CreateIndex
CREATE UNIQUE INDEX "explanations_question_id_key" ON "explanations"("question_id");

-- CreateIndex
CREATE INDEX "content_reviews_question_id_idx" ON "content_reviews"("question_id");

-- CreateIndex
CREATE INDEX "content_reviews_reviewer_id_idx" ON "content_reviews"("reviewer_id");

-- CreateIndex
CREATE INDEX "mock_exams_discipline_id_idx" ON "mock_exams"("discipline_id");

-- CreateIndex
CREATE INDEX "mock_exams_blueprint_id_idx" ON "mock_exams"("blueprint_id");

-- CreateIndex
CREATE INDEX "mock_exam_items_mock_exam_id_idx" ON "mock_exam_items"("mock_exam_id");

-- CreateIndex
CREATE INDEX "mock_exam_items_question_id_idx" ON "mock_exam_items"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_items_mock_exam_id_sort_order_key" ON "mock_exam_items"("mock_exam_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_items_mock_exam_id_question_id_key" ON "mock_exam_items"("mock_exam_id", "question_id");

-- CreateIndex
CREATE INDEX "attempts_user_id_idx" ON "attempts"("user_id");

-- CreateIndex
CREATE INDEX "attempts_discipline_id_idx" ON "attempts"("discipline_id");

-- CreateIndex
CREATE INDEX "attempts_mock_exam_id_idx" ON "attempts"("mock_exam_id");

-- CreateIndex
CREATE INDEX "attempt_responses_attempt_id_idx" ON "attempt_responses"("attempt_id");

-- CreateIndex
CREATE INDEX "attempt_responses_question_id_idx" ON "attempt_responses"("question_id");

-- CreateIndex
CREATE INDEX "attempt_responses_selected_option_id_idx" ON "attempt_responses"("selected_option_id");

-- CreateIndex
CREATE UNIQUE INDEX "attempt_responses_attempt_id_question_id_key" ON "attempt_responses"("attempt_id", "question_id");

-- CreateIndex
CREATE INDEX "attempt_events_attempt_id_idx" ON "attempt_events"("attempt_id");

-- CreateIndex
CREATE INDEX "attempt_events_device_id_idx" ON "attempt_events"("device_id");

-- CreateIndex
CREATE UNIQUE INDEX "attempt_events_device_id_client_event_id_key" ON "attempt_events"("device_id", "client_event_id");

-- CreateIndex
CREATE INDEX "offline_packs_discipline_id_idx" ON "offline_packs"("discipline_id");

-- CreateIndex
CREATE UNIQUE INDEX "offline_packs_discipline_id_pack_version_key" ON "offline_packs"("discipline_id", "pack_version");

-- CreateIndex
CREATE INDEX "offline_pack_leases_user_id_idx" ON "offline_pack_leases"("user_id");

-- CreateIndex
CREATE INDEX "offline_pack_leases_device_id_idx" ON "offline_pack_leases"("device_id");

-- CreateIndex
CREATE INDEX "offline_pack_leases_offline_pack_id_idx" ON "offline_pack_leases"("offline_pack_id");

-- CreateIndex
CREATE INDEX "offline_pack_leases_entitlement_id_idx" ON "offline_pack_leases"("entitlement_id");

-- CreateIndex
CREATE INDEX "mastery_snapshots_user_id_idx" ON "mastery_snapshots"("user_id");

-- CreateIndex
CREATE INDEX "mastery_snapshots_blueprint_module_id_idx" ON "mastery_snapshots"("blueprint_module_id");

-- CreateIndex
CREATE UNIQUE INDEX "mastery_snapshots_user_id_blueprint_module_id_key" ON "mastery_snapshots"("user_id", "blueprint_module_id");

-- CreateIndex
CREATE INDEX "readiness_reports_user_id_idx" ON "readiness_reports"("user_id");

-- CreateIndex
CREATE INDEX "readiness_reports_discipline_id_idx" ON "readiness_reports"("discipline_id");

-- CreateIndex
CREATE INDEX "readiness_reports_blueprint_id_idx" ON "readiness_reports"("blueprint_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_code_key" ON "products"("code");

-- CreateIndex
CREATE INDEX "products_discipline_id_idx" ON "products"("discipline_id");

-- CreateIndex
CREATE INDEX "products_exam_sitting_id_idx" ON "products"("exam_sitting_id");

-- CreateIndex
CREATE INDEX "price_versions_product_id_idx" ON "price_versions"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_idempotency_key_key" ON "orders"("idempotency_key");

-- CreateIndex
CREATE INDEX "orders_user_id_idx" ON "orders"("user_id");

-- CreateIndex
CREATE INDEX "orders_product_id_idx" ON "orders"("product_id");

-- CreateIndex
CREATE INDEX "orders_price_version_id_idx" ON "orders"("price_version_id");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tx_ref_key" ON "payments"("tx_ref");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "payment_events_payment_id_idx" ON "payment_events"("payment_id");

-- CreateIndex
CREATE INDEX "payment_events_tx_ref_idx" ON "payment_events"("tx_ref");

-- CreateIndex
CREATE INDEX "entitlements_user_id_status_idx" ON "entitlements"("user_id", "status");

-- CreateIndex
CREATE INDEX "entitlements_exam_sitting_id_idx" ON "entitlements"("exam_sitting_id");

-- CreateIndex
CREATE INDEX "entitlements_source_order_id_idx" ON "entitlements"("source_order_id");

-- CreateIndex
CREATE INDEX "refunds_order_id_idx" ON "refunds"("order_id");

-- CreateIndex
CREATE INDEX "refunds_requested_by_id_idx" ON "refunds"("requested_by_id");

-- CreateIndex
CREATE INDEX "refunds_processed_by_id_idx" ON "refunds"("processed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_purchases_order_id_key" ON "group_purchases"("order_id");

-- CreateIndex
CREATE INDEX "group_purchases_buyer_user_id_idx" ON "group_purchases"("buyer_user_id");

-- CreateIndex
CREATE INDEX "group_purchases_discipline_id_idx" ON "group_purchases"("discipline_id");

-- CreateIndex
CREATE INDEX "group_purchases_exam_sitting_id_idx" ON "group_purchases"("exam_sitting_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_codes_code_hash_key" ON "seat_codes"("code_hash");

-- CreateIndex
CREATE INDEX "seat_codes_group_purchase_id_idx" ON "seat_codes"("group_purchase_id");

-- CreateIndex
CREATE INDEX "seat_codes_exam_sitting_id_idx" ON "seat_codes"("exam_sitting_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_redemptions_seat_code_id_key" ON "seat_redemptions"("seat_code_id");

-- CreateIndex
CREATE UNIQUE INDEX "seat_redemptions_entitlement_id_key" ON "seat_redemptions"("entitlement_id");

-- CreateIndex
CREATE INDEX "seat_redemptions_user_id_idx" ON "seat_redemptions"("user_id");

-- CreateIndex
CREATE INDEX "tutor_sessions_user_id_idx" ON "tutor_sessions"("user_id");

-- CreateIndex
CREATE INDEX "tutor_sessions_question_id_idx" ON "tutor_sessions"("question_id");

-- CreateIndex
CREATE INDEX "tutor_usage_ledger_tutor_session_id_idx" ON "tutor_usage_ledger"("tutor_session_id");

-- CreateIndex
CREATE INDEX "tutor_usage_ledger_user_id_created_at_idx" ON "tutor_usage_ledger"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "support_tickets_user_id_idx" ON "support_tickets"("user_id");

-- CreateIndex
CREATE INDEX "support_tickets_order_id_idx" ON "support_tickets"("order_id");

-- CreateIndex
CREATE INDEX "support_tickets_status_created_at_idx" ON "support_tickets"("status", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_idx" ON "audit_logs"("actor_user_id");

-- CreateIndex
CREATE INDEX "audit_logs_target_type_target_id_idx" ON "audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phone_identities" ADD CONSTRAINT "phone_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blueprints" ADD CONSTRAINT "blueprints_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blueprint_modules" ADD CONSTRAINT "blueprint_modules_blueprint_id_fkey" FOREIGN KEY ("blueprint_id") REFERENCES "blueprints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_blueprint_module_id_fkey" FOREIGN KEY ("blueprint_module_id") REFERENCES "blueprint_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_options" ADD CONSTRAINT "question_options_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "explanations" ADD CONSTRAINT "explanations_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exams" ADD CONSTRAINT "mock_exams_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exams" ADD CONSTRAINT "mock_exams_blueprint_id_fkey" FOREIGN KEY ("blueprint_id") REFERENCES "blueprints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_items" ADD CONSTRAINT "mock_exam_items_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "mock_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_items" ADD CONSTRAINT "mock_exam_items_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "mock_exams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_responses" ADD CONSTRAINT "attempt_responses_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_responses" ADD CONSTRAINT "attempt_responses_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_responses" ADD CONSTRAINT "attempt_responses_selected_option_id_fkey" FOREIGN KEY ("selected_option_id") REFERENCES "question_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_events" ADD CONSTRAINT "attempt_events_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_events" ADD CONSTRAINT "attempt_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_packs" ADD CONSTRAINT "offline_packs_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_pack_leases" ADD CONSTRAINT "offline_pack_leases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_pack_leases" ADD CONSTRAINT "offline_pack_leases_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_pack_leases" ADD CONSTRAINT "offline_pack_leases_offline_pack_id_fkey" FOREIGN KEY ("offline_pack_id") REFERENCES "offline_packs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offline_pack_leases" ADD CONSTRAINT "offline_pack_leases_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "entitlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mastery_snapshots" ADD CONSTRAINT "mastery_snapshots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mastery_snapshots" ADD CONSTRAINT "mastery_snapshots_blueprint_module_id_fkey" FOREIGN KEY ("blueprint_module_id") REFERENCES "blueprint_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "readiness_reports" ADD CONSTRAINT "readiness_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "readiness_reports" ADD CONSTRAINT "readiness_reports_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "readiness_reports" ADD CONSTRAINT "readiness_reports_blueprint_id_fkey" FOREIGN KEY ("blueprint_id") REFERENCES "blueprints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_exam_sitting_id_fkey" FOREIGN KEY ("exam_sitting_id") REFERENCES "exam_sittings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_versions" ADD CONSTRAINT "price_versions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_price_version_id_fkey" FOREIGN KEY ("price_version_id") REFERENCES "price_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_exam_sitting_id_fkey" FOREIGN KEY ("exam_sitting_id") REFERENCES "exam_sittings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_source_order_id_fkey" FOREIGN KEY ("source_order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_processed_by_id_fkey" FOREIGN KEY ("processed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_purchases" ADD CONSTRAINT "group_purchases_buyer_user_id_fkey" FOREIGN KEY ("buyer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_purchases" ADD CONSTRAINT "group_purchases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_purchases" ADD CONSTRAINT "group_purchases_discipline_id_fkey" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_purchases" ADD CONSTRAINT "group_purchases_exam_sitting_id_fkey" FOREIGN KEY ("exam_sitting_id") REFERENCES "exam_sittings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_codes" ADD CONSTRAINT "seat_codes_group_purchase_id_fkey" FOREIGN KEY ("group_purchase_id") REFERENCES "group_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_codes" ADD CONSTRAINT "seat_codes_exam_sitting_id_fkey" FOREIGN KEY ("exam_sitting_id") REFERENCES "exam_sittings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_redemptions" ADD CONSTRAINT "seat_redemptions_seat_code_id_fkey" FOREIGN KEY ("seat_code_id") REFERENCES "seat_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_redemptions" ADD CONSTRAINT "seat_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_redemptions" ADD CONSTRAINT "seat_redemptions_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "entitlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_sessions" ADD CONSTRAINT "tutor_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_sessions" ADD CONSTRAINT "tutor_sessions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_usage_ledger" ADD CONSTRAINT "tutor_usage_ledger_tutor_session_id_fkey" FOREIGN KEY ("tutor_session_id") REFERENCES "tutor_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_usage_ledger" ADD CONSTRAINT "tutor_usage_ledger_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
