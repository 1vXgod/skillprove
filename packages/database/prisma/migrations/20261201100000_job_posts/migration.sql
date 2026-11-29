-- CreateEnum
CREATE TYPE "JobPostStatus" AS ENUM ('DRAFT', 'OPEN', 'PAUSED', 'CLOSED');

-- CreateTable
CREATE TABLE "job_posts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "work_mode" "WorkMode" NOT NULL,
    "city" TEXT,
    "country_code" CHAR(2),
    "employment_type" "EmploymentType" NOT NULL,
    "language" VARCHAR(10) NOT NULL,
    "salary_min" INTEGER,
    "salary_max" INTEGER,
    "salary_currency" CHAR(3),
    "salary_period" "PayPeriod",
    "status" "JobPostStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "paused_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_post_skills" (
    "job_post_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "is_required" BOOLEAN NOT NULL,
    "minimum_level" "DifficultyLevel" NOT NULL,

    CONSTRAINT "job_post_skills_pkey" PRIMARY KEY ("job_post_id","skill_id")
);

-- CreateTable
CREATE TABLE "company_follows" (
    "user_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_follows_pkey" PRIMARY KEY ("user_id","company_id")
);

-- CreateTable
CREATE TABLE "saved_jobs" (
    "user_id" UUID NOT NULL,
    "job_post_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_jobs_pkey" PRIMARY KEY ("user_id","job_post_id")
);

-- CreateIndex
CREATE INDEX "job_posts_status_published_at_idx" ON "job_posts"("status", "published_at");

-- CreateIndex
CREATE INDEX "job_posts_company_id_status_idx" ON "job_posts"("company_id", "status");

-- CreateIndex
CREATE INDEX "job_post_skills_skill_id_idx" ON "job_post_skills"("skill_id");

-- CreateIndex
CREATE INDEX "company_follows_company_id_idx" ON "company_follows"("company_id");

-- CreateIndex
CREATE INDEX "saved_jobs_job_post_id_idx" ON "saved_jobs"("job_post_id");

-- AddForeignKey
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_post_skills" ADD CONSTRAINT "job_post_skills_job_post_id_fkey" FOREIGN KEY ("job_post_id") REFERENCES "job_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_post_skills" ADD CONSTRAINT "job_post_skills_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_follows" ADD CONSTRAINT "company_follows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_follows" ADD CONSTRAINT "company_follows_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_jobs" ADD CONSTRAINT "saved_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_jobs" ADD CONSTRAINT "saved_jobs_job_post_id_fkey" FOREIGN KEY ("job_post_id") REFERENCES "job_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written rules (Milestone 9, slice 1). `migrate diff` cannot see anything below; see
-- docs/database.md. The repository checks the same rules first with friendlier errors; these are
-- the backstop for races and for code that bypasses it.
-- ---------------------------------------------------------------------------

-- Every job states remote or a city (with its country) before it is published; drafts may be
-- incomplete. There is no default location.
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_location"
  CHECK ("status" = 'DRAFT' OR "work_mode" = 'REMOTE' OR ("city" IS NOT NULL AND btrim("city") <> '' AND "country_code" IS NOT NULL));
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_country_code" CHECK ("country_code" IS NULL OR "country_code" ~ '^[A-Z]{2}$');
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_text" CHECK (btrim("title") <> '' AND btrim("description") <> '');
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_language" CHECK ("language" IN ('sq', 'en'));

-- Salary is information only: no amounts at all, or at least one amount with its currency and
-- period; never negative, and the minimum is not above the maximum.
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_salary" CHECK (
  ("salary_min" IS NULL OR "salary_min" >= 0) AND ("salary_max" IS NULL OR "salary_max" >= 0)
  AND ("salary_min" IS NULL OR "salary_max" IS NULL OR "salary_min" <= "salary_max")
  AND (
    ("salary_min" IS NULL AND "salary_max" IS NULL AND "salary_currency" IS NULL AND "salary_period" IS NULL)
    OR (("salary_min" IS NOT NULL OR "salary_max" IS NOT NULL) AND "salary_currency" ~ '^[A-Z]{3}$' AND "salary_period" IS NOT NULL)
  )
);

-- Each status carries its date.
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_status_dates" CHECK (
  ("status" = 'DRAFT' OR "published_at" IS NOT NULL)
  AND ("status" <> 'PAUSED' OR "paused_at" IS NOT NULL)
  AND ("status" <> 'CLOSED' OR "closed_at" IS NOT NULL)
);

-- Status changes. A job is created as a DRAFT. Allowed: DRAFT -> OPEN or CLOSED, OPEN -> PAUSED
-- or CLOSED, PAUSED -> OPEN or CLOSED. CLOSED is final: a closed job cannot change at all. A job
-- never moves to another company. Becoming OPEN needs a VERIFIED company and a required skill.
CREATE FUNCTION guard_job_post() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'job_post_transition: a job is created as a draft' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'CLOSED' THEN
      RAISE EXCEPTION 'job_post_closed: a closed job cannot change' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."company_id" <> OLD."company_id" THEN
      RAISE EXCEPTION 'job_post_company: a job cannot move to another company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" <> OLD."status" AND NOT (
      (OLD."status" = 'DRAFT' AND NEW."status" IN ('OPEN', 'CLOSED'))
      OR (OLD."status" = 'OPEN' AND NEW."status" IN ('PAUSED', 'CLOSED'))
      OR (OLD."status" = 'PAUSED' AND NEW."status" IN ('OPEN', 'CLOSED'))
    ) THEN
      RAISE EXCEPTION 'job_post_transition: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" = 'OPEN' AND OLD."status" <> 'OPEN' THEN
      IF NOT EXISTS (SELECT 1 FROM "companies" c WHERE c."id" = NEW."company_id" AND c."verification_status" = 'VERIFIED' AND c."deleted_at" IS NULL) THEN
        RAISE EXCEPTION 'job_post_unverified: only a verified company can publish jobs' USING ERRCODE = 'check_violation';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM "job_post_skills" s WHERE s."job_post_id" = NEW."id" AND s."is_required") THEN
        RAISE EXCEPTION 'job_post_required_skill: a published job needs at least one required skill' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER job_posts_guard BEFORE INSERT OR UPDATE ON "job_posts"
  FOR EACH ROW EXECUTE FUNCTION guard_job_post();

-- Skills of a closed job cannot change, and an OPEN or PAUSED job always keeps a required skill.
-- Checked at the end of each statement, so a change that adds the new required skill before
-- removing the old one passes. Deleting a job (cascade) is not blocked.
CREATE FUNCTION guard_job_post_skills() RETURNS trigger AS $$
DECLARE
  job_id uuid := COALESCE(NEW."job_post_id", OLD."job_post_id");
  job_status "JobPostStatus";
BEGIN
  SELECT j."status" INTO job_status FROM "job_posts" j WHERE j."id" = job_id;
  IF job_status IS NULL THEN
    RETURN NULL;
  END IF;
  IF job_status = 'CLOSED' THEN
    RAISE EXCEPTION 'job_post_closed: the skills of a closed job cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF job_status IN ('OPEN', 'PAUSED')
     AND NOT EXISTS (SELECT 1 FROM "job_post_skills" s WHERE s."job_post_id" = job_id AND s."is_required") THEN
    RAISE EXCEPTION 'job_post_required_skill: a published job needs at least one required skill' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER job_post_skills_guard
  AFTER INSERT OR UPDATE OR DELETE ON "job_post_skills"
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION guard_job_post_skills();

-- Jobs follow the company's verification: losing VERIFIED pauses its OPEN jobs (hidden from
-- candidates, data kept); becoming VERIFIED again reopens its PAUSED jobs. However the status
-- changes (admin API, dev script, later admin tools), the jobs follow.
CREATE FUNCTION sync_job_posts_with_verification() RETURNS trigger AS $$
BEGIN
  IF OLD."verification_status" = 'VERIFIED' AND NEW."verification_status" <> 'VERIFIED' THEN
    UPDATE "job_posts" SET "status" = 'PAUSED', "paused_at" = now(), "updated_at" = now()
      WHERE "company_id" = NEW."id" AND "status" = 'OPEN';
  ELSIF OLD."verification_status" <> 'VERIFIED' AND NEW."verification_status" = 'VERIFIED' THEN
    UPDATE "job_posts" SET "status" = 'OPEN', "paused_at" = NULL, "updated_at" = now()
      WHERE "company_id" = NEW."id" AND "status" = 'PAUSED';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER companies_sync_job_posts AFTER UPDATE OF "verification_status" ON "companies"
  FOR EACH ROW EXECUTE FUNCTION sync_job_posts_with_verification();
