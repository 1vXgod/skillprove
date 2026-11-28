-- Additive only (Milestone 8, slice 5): owners' requests to have a company verified, checked by
-- hand by the SkillProve team (docs/companies.md). No existing row, constraint or trigger changes.

-- CreateEnum
CREATE TYPE "VerificationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "company_verification_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legal_name" TEXT NOT NULL,
    "registration_number" TEXT NOT NULL,
    "website_url" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "status" "VerificationRequestStatus" NOT NULL DEFAULT 'PENDING',
    "submitted_by_id" UUID,
    "reviewed_by_id" UUID,
    "reviewer_type" "ActorType",
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),

    CONSTRAINT "company_verification_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_verification_requests_status_created_at_idx" ON "company_verification_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "company_verification_requests_company_id_created_at_idx" ON "company_verification_requests"("company_id", "created_at");

-- AddForeignKey
ALTER TABLE "company_verification_requests" ADD CONSTRAINT "company_verification_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_verification_requests" ADD CONSTRAINT "company_verification_requests_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_verification_requests" ADD CONSTRAINT "company_verification_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written below: `migrate diff` cannot see these. See docs/database.md.

-- One open request per company; decided ones stay as history.
CREATE UNIQUE INDEX "company_verification_requests_one_pending" ON "company_verification_requests"("company_id")
  WHERE "status" = 'PENDING';

ALTER TABLE "company_verification_requests"
  ADD CONSTRAINT "company_verification_requests_contact_email_lowercase" CHECK ("contact_email" = lower("contact_email")),
  ADD CONSTRAINT "company_verification_requests_registration_number_digits" CHECK ("registration_number" ~ '^[0-9]{1,20}$'),
  ADD CONSTRAINT "company_verification_requests_website_url_format" CHECK ("website_url" ~ '^https?://'),
  ADD CONSTRAINT "company_verification_requests_review_note_length" CHECK ("review_note" IS NULL OR char_length("review_note") <= 500),
  -- A pending request has no review; a decided one has a time and a reviewer type.
  ADD CONSTRAINT "company_verification_requests_review_consistent" CHECK (
    ("status" = 'PENDING' AND "reviewed_at" IS NULL AND "reviewer_type" IS NULL AND "reviewed_by_id" IS NULL)
    OR ("status" <> 'PENDING' AND "reviewed_at" IS NOT NULL AND "reviewer_type" IS NOT NULL)
  );
