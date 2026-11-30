-- Additive only (Milestone 10, slice 1): candidates' applications to jobs. Decided 2026-11-30, see
-- docs/STATUS.md "Milestone 10 plan". No existing row, constraint or trigger changes, apart from
-- adding APPLICATION_UPDATE to the notification types.

-- CreateEnum
CREATE TYPE "JobApplicationStatus" AS ENUM ('SUBMITTED', 'VIEWED', 'SHORTLISTED', 'DECLINED', 'WITHDRAWN');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'APPLICATION_UPDATE';

-- CreateTable
CREATE TABLE "job_applications" (
    "id" UUID NOT NULL,
    "job_post_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "candidate_user_id" UUID NOT NULL,
    "status" "JobApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "fit_version" VARCHAR(20) NOT NULL,
    "fit" INTEGER NOT NULL,
    "fit_breakdown" JSONB NOT NULL,
    "consented_at" TIMESTAMPTZ(3) NOT NULL,
    "consent_shown" JSONB NOT NULL,
    "viewed_at" TIMESTAMPTZ(3),
    "shortlisted_at" TIMESTAMPTZ(3),
    "declined_at" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_applications_company_id_job_post_id_status_idx" ON "job_applications"("company_id", "job_post_id", "status");

-- CreateIndex
CREATE INDEX "job_applications_candidate_user_id_created_at_idx" ON "job_applications"("candidate_user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_job_post_id_candidate_user_id_key" ON "job_applications"("job_post_id", "candidate_user_id");

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_post_id_fkey" FOREIGN KEY ("job_post_id") REFERENCES "job_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_candidate_user_id_fkey" FOREIGN KEY ("candidate_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- Hand-written rules (migrate diff cannot see these; change them only through a new migration).
-- ---------------------------------------------------------------------------------------------

-- The fit snapshot: a versioned 0-100 number with its breakdown.
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_fit" CHECK (
  "fit" BETWEEN 0 AND 100
  AND "fit_version" ~ '^fit-v[0-9]+$'
  AND jsonb_typeof("fit_breakdown") = 'object'
  AND pg_column_size("fit_breakdown") <= 16384
);

-- The consent record: exactly what the preview showed, as an object of bounded size.
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_consent" CHECK (
  jsonb_typeof("consent_shown") = 'object'
  AND pg_column_size("consent_shown") <= 65536
);

-- Each status carries its date.
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_status_dates" CHECK (
  ("status" <> 'VIEWED' OR "viewed_at" IS NOT NULL)
  AND ("status" <> 'SHORTLISTED' OR "shortlisted_at" IS NOT NULL)
  AND ("status" <> 'DECLINED' OR "declined_at" IS NOT NULL)
  AND ("status" <> 'WITHDRAWN' OR "withdrawn_at" IS NOT NULL)
);

-- An application is created as SUBMITTED, for an OPEN job of a VERIFIED company, by an active
-- account, with the job's own company. Afterwards only the status and its dates change:
-- SUBMITTED -> VIEWED, SHORTLISTED, DECLINED or WITHDRAWN; VIEWED -> SHORTLISTED, DECLINED or
-- WITHDRAWN; SHORTLISTED -> DECLINED or WITHDRAWN. DECLINED and WITHDRAWN are final, and a status
-- date, once set, never changes. Deleting (account deletion) is not blocked.
CREATE FUNCTION guard_job_application() RETURNS trigger AS $$
DECLARE
  job_company uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'SUBMITTED' OR NEW."viewed_at" IS NOT NULL OR NEW."shortlisted_at" IS NOT NULL
       OR NEW."declined_at" IS NOT NULL OR NEW."withdrawn_at" IS NOT NULL THEN
      RAISE EXCEPTION 'job_application_transition: an application is created as submitted' USING ERRCODE = 'check_violation';
    END IF;
    SELECT j."company_id" INTO job_company
      FROM "job_posts" j JOIN "companies" c ON c."id" = j."company_id"
      WHERE j."id" = NEW."job_post_id" AND j."status" = 'OPEN' AND c."verification_status" = 'VERIFIED' AND c."deleted_at" IS NULL;
    IF job_company IS NULL THEN
      RAISE EXCEPTION 'job_application_job_closed: only an open job of a verified company takes applications' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."company_id" <> job_company THEN
      RAISE EXCEPTION 'job_application_company: the company must be the job''s company' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = NEW."candidate_user_id" AND u."status" = 'ACTIVE') THEN
      RAISE EXCEPTION 'job_application_candidate: only an active account can apply' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."status" IN ('DECLINED', 'WITHDRAWN') THEN
    RAISE EXCEPTION 'job_application_final: a % application cannot change', lower(OLD."status"::text) USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."job_post_id" <> OLD."job_post_id" OR NEW."company_id" <> OLD."company_id" OR NEW."candidate_user_id" <> OLD."candidate_user_id"
     OR NEW."fit_version" <> OLD."fit_version" OR NEW."fit" <> OLD."fit" OR NEW."fit_breakdown" <> OLD."fit_breakdown"
     OR NEW."consented_at" <> OLD."consented_at" OR NEW."consent_shown" <> OLD."consent_shown" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'job_application_frozen: only the status of an application changes' USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD."viewed_at" IS NOT NULL AND NEW."viewed_at" IS DISTINCT FROM OLD."viewed_at")
     OR (OLD."shortlisted_at" IS NOT NULL AND NEW."shortlisted_at" IS DISTINCT FROM OLD."shortlisted_at")
     OR (OLD."declined_at" IS NOT NULL AND NEW."declined_at" IS DISTINCT FROM OLD."declined_at")
     OR (OLD."withdrawn_at" IS NOT NULL AND NEW."withdrawn_at" IS DISTINCT FROM OLD."withdrawn_at") THEN
    RAISE EXCEPTION 'job_application_frozen: a status date never changes' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
    (OLD."status" = 'SUBMITTED' AND NEW."status" IN ('VIEWED', 'SHORTLISTED', 'DECLINED', 'WITHDRAWN'))
    OR (OLD."status" = 'VIEWED' AND NEW."status" IN ('SHORTLISTED', 'DECLINED', 'WITHDRAWN'))
    OR (OLD."status" = 'SHORTLISTED' AND NEW."status" IN ('DECLINED', 'WITHDRAWN'))
  ) THEN
    RAISE EXCEPTION 'job_application_transition: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER job_applications_guard BEFORE INSERT OR UPDATE ON "job_applications"
  FOR EACH ROW EXECUTE FUNCTION guard_job_application();
