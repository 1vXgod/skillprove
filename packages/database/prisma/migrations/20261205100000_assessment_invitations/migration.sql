-- CreateEnum
CREATE TYPE "AssessmentInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'COMPLETED');

-- AlterTable
ALTER TABLE "assessment_attempts" ADD COLUMN     "invitation_id" UUID;

-- CreateTable
CREATE TABLE "assessment_invitations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "assessment_version_id" UUID NOT NULL,
    "candidate_user_id" UUID NOT NULL,
    "invited_by_id" UUID,
    "status" "AssessmentInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "passing_score" INTEGER,
    "consent_shown" JSONB,
    "result_score" DECIMAL(5,2),
    "result_passed" BOOLEAN,
    "result_skills" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMPTZ(3),
    "declined_at" TIMESTAMPTZ(3),
    "expired_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "assessment_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_candidates" (
    "company_id" UUID NOT NULL,
    "candidate_user_id" UUID NOT NULL,
    "saved_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_candidates_pkey" PRIMARY KEY ("company_id","candidate_user_id")
);

-- CreateIndex
CREATE INDEX "assessment_invitations_candidate_user_id_status_idx" ON "assessment_invitations"("candidate_user_id", "status");

-- CreateIndex
CREATE INDEX "assessment_invitations_company_id_assessment_id_status_idx" ON "assessment_invitations"("company_id", "assessment_id", "status");

-- CreateIndex
CREATE INDEX "assessment_invitations_company_id_created_at_idx" ON "assessment_invitations"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "saved_candidates_candidate_user_id_idx" ON "saved_candidates"("candidate_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_attempts_invitation_id_key" ON "assessment_attempts"("invitation_id");

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "assessment_invitations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_candidate_user_id_fkey" FOREIGN KEY ("candidate_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_candidates" ADD CONSTRAINT "saved_candidates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_candidates" ADD CONSTRAINT "saved_candidates_candidate_user_id_fkey" FOREIGN KEY ("candidate_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_candidates" ADD CONSTRAINT "saved_candidates_saved_by_id_fkey" FOREIGN KEY ("saved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written rules (migrate diff cannot see these). Milestone 12, slice 1.
-- ---------------------------------------------------------------------------

-- Scores 0 to 100; each status carries its date; a result exists exactly when completed.
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_passing_score" CHECK ("passing_score" IS NULL OR "passing_score" BETWEEN 0 AND 100);
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_result_score" CHECK ("result_score" IS NULL OR "result_score" BETWEEN 0 AND 100);
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_status_dates" CHECK (
  ("status" <> 'ACCEPTED' OR "accepted_at" IS NOT NULL)
  AND ("status" <> 'DECLINED' OR "declined_at" IS NOT NULL)
  AND ("status" <> 'EXPIRED' OR "expired_at" IS NOT NULL)
  AND ("status" <> 'COMPLETED' OR ("completed_at" IS NOT NULL AND "accepted_at" IS NOT NULL))
);
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_result" CHECK (
  ("status" = 'COMPLETED') = ("result_score" IS NOT NULL AND "result_skills" IS NOT NULL)
  AND ("result_passed" IS NULL OR "result_score" IS NOT NULL)
  AND ("result_skills" IS NULL OR jsonb_typeof("result_skills") = 'array')
  AND ("consent_shown" IS NULL OR (jsonb_typeof("consent_shown") = 'object' AND pg_column_size("consent_shown") <= 16384))
);

-- One open (pending or accepted) invitation per candidate and assessment.
CREATE UNIQUE INDEX "assessment_invitations_one_open" ON "assessment_invitations"("assessment_id", "candidate_user_id") WHERE "status" IN ('PENDING', 'ACCEPTED');

-- Created PENDING, by a verified company, for its own published assessment version, to an active
-- candidate who switched on "discoverable"; deadline 3 to 30 days after creation; not within 30
-- days of a decline or 7 days of an expiry of the same assessment for the same candidate; at most
-- 30 per company per rolling 24 hours (checked under a per-company lock). Afterwards only the
-- status, its date and, once, the consent record and the frozen result change:
-- PENDING -> ACCEPTED, DECLINED or EXPIRED; ACCEPTED -> COMPLETED or EXPIRED. DECLINED, EXPIRED and
-- COMPLETED are final.
CREATE FUNCTION guard_assessment_invitation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtext('assessment_invitations:' || NEW."company_id"::text));
    IF NEW."status" <> 'PENDING' OR NEW."accepted_at" IS NOT NULL OR NEW."declined_at" IS NOT NULL OR NEW."expired_at" IS NOT NULL
       OR NEW."completed_at" IS NOT NULL OR NEW."result_score" IS NOT NULL OR NEW."result_skills" IS NOT NULL OR NEW."consent_shown" IS NOT NULL THEN
      RAISE EXCEPTION 'invitation_new: an invitation starts pending, with no result' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "companies" c WHERE c."id" = NEW."company_id" AND c."verification_status" = 'VERIFIED' AND c."deleted_at" IS NULL) THEN
      RAISE EXCEPTION 'invitation_company: only a verified company can invite' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "assessment_versions" v JOIN "assessments" a ON a."id" = v."assessment_id"
      WHERE v."id" = NEW."assessment_version_id" AND v."assessment_id" = NEW."assessment_id" AND v."status" = 'PUBLISHED'
        AND a."owner_company_id" = NEW."company_id" AND a."deleted_at" IS NULL
    ) THEN
      RAISE EXCEPTION 'invitation_assessment: only a published version of the company''s own assessment' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "users" u
      JOIN "candidate_profiles" p ON p."user_id" = u."id"
      JOIN "candidate_privacy_settings" s ON s."profile_id" = p."id"
      WHERE u."id" = NEW."candidate_user_id" AND u."status" = 'ACTIVE' AND s."is_discoverable"
    ) THEN
      RAISE EXCEPTION 'invitation_candidate: only an active, discoverable candidate can be invited' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."deadline" < NEW."created_at" + interval '3 days' OR NEW."deadline" > NEW."created_at" + interval '30 days' THEN
      RAISE EXCEPTION 'invitation_deadline: the deadline is 3 to 30 days away' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "assessment_invitations" i
      WHERE i."assessment_id" = NEW."assessment_id" AND i."candidate_user_id" = NEW."candidate_user_id"
        AND ((i."status" = 'DECLINED' AND i."declined_at" > NEW."created_at" - interval '30 days')
          OR (i."status" = 'EXPIRED' AND i."expired_at" > NEW."created_at" - interval '7 days'))
    ) THEN
      RAISE EXCEPTION 'invitation_wait: too soon after a decline (30 days) or an expiry (7 days)' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM "assessment_invitations" i WHERE i."company_id" = NEW."company_id" AND i."created_at" > NEW."created_at" - interval '24 hours') >= 30 THEN
      RAISE EXCEPTION 'invitation_limit: at most 30 invitations per company per 24 hours' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."status" IN ('DECLINED', 'EXPIRED', 'COMPLETED') THEN
    RAISE EXCEPTION 'invitation_final: a % invitation cannot change', lower(OLD."status"::text) USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."company_id" <> OLD."company_id" OR NEW."assessment_id" <> OLD."assessment_id" OR NEW."assessment_version_id" <> OLD."assessment_version_id"
     OR NEW."candidate_user_id" <> OLD."candidate_user_id" OR NEW."deadline" <> OLD."deadline" OR NEW."created_at" <> OLD."created_at"
     OR NEW."passing_score" IS DISTINCT FROM OLD."passing_score" OR NEW."invited_by_id" IS DISTINCT FROM OLD."invited_by_id" AND NEW."invited_by_id" IS NOT NULL THEN
    RAISE EXCEPTION 'invitation_frozen: only the status, its date, the consent and the result change' USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD."consent_shown" IS NOT NULL AND NEW."consent_shown" IS DISTINCT FROM OLD."consent_shown")
     OR (OLD."accepted_at" IS NOT NULL AND NEW."accepted_at" IS DISTINCT FROM OLD."accepted_at") THEN
    RAISE EXCEPTION 'invitation_frozen: the consent and dates never change once set' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
    (OLD."status" = 'PENDING' AND NEW."status" IN ('ACCEPTED', 'DECLINED', 'EXPIRED'))
    OR (OLD."status" = 'ACCEPTED' AND NEW."status" IN ('COMPLETED', 'EXPIRED'))
  ) THEN
    RAISE EXCEPTION 'invitation_transition: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" = 'ACCEPTED' AND OLD."status" = 'PENDING' AND NEW."consent_shown" IS NULL THEN
    RAISE EXCEPTION 'invitation_consent: accepting records what the company will see' USING ERRCODE = 'check_violation';
  END IF;
  -- The result is written only by completing; before that it stays empty.
  IF NEW."status" <> 'COMPLETED' AND (NEW."result_score" IS NOT NULL OR NEW."result_skills" IS NOT NULL OR NEW."result_passed" IS NOT NULL) THEN
    RAISE EXCEPTION 'invitation_result: only a completed invitation has a result' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_invitations_guard BEFORE INSERT OR UPDATE ON "assessment_invitations"
  FOR EACH ROW EXECUTE FUNCTION guard_assessment_invitation();

-- An attempt for an invitation: only the invited candidate, the invited version, an accepted
-- invitation, before its deadline, and once (unique index on invitation_id). The link never moves
-- to another invitation; it may only become empty when the invitation is deleted with the account.
CREATE FUNCTION guard_invited_attempt() RETURNS trigger AS $$
DECLARE
  inv "assessment_invitations"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."invitation_id" IS NOT NULL AND NEW."invitation_id" IS DISTINCT FROM OLD."invitation_id" AND NEW."invitation_id" IS NOT NULL THEN
      RAISE EXCEPTION 'attempt_invitation: an attempt stays with its invitation' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."invitation_id" IS NULL AND NEW."invitation_id" IS NOT NULL THEN
      RAISE EXCEPTION 'attempt_invitation: an attempt is linked to an invitation only when it starts' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."invitation_id" IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO inv FROM "assessment_invitations" WHERE "id" = NEW."invitation_id";
  IF inv."status" <> 'ACCEPTED' OR inv."candidate_user_id" <> NEW."candidate_user_id" OR inv."assessment_version_id" <> NEW."assessment_version_id" THEN
    RAISE EXCEPTION 'attempt_invitation: only the invited candidate, for the invited version, once accepted' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."started_at" > inv."deadline" THEN
    RAISE EXCEPTION 'attempt_invitation_deadline: the invitation''s deadline has passed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_attempts_invitation_guard BEFORE INSERT OR UPDATE ON "assessment_attempts"
  FOR EACH ROW EXECUTE FUNCTION guard_invited_attempt();

-- Saved candidates: only by a verified company. Saving is private; nothing here notifies anyone.
CREATE FUNCTION guard_saved_candidate() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "companies" c WHERE c."id" = NEW."company_id" AND c."verification_status" = 'VERIFIED' AND c."deleted_at" IS NULL) THEN
    RAISE EXCEPTION 'saved_candidate_company: only a verified company can save candidates' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER saved_candidates_guard BEFORE INSERT ON "saved_candidates"
  FOR EACH ROW EXECUTE FUNCTION guard_saved_candidate();

-- Invited attempts sit outside the assessment's attempt limit: each invitation allows exactly one
-- (the unique invitation_id), and only attempts without an invitation count toward max_attempts.
-- attempt_number still numbers all of a candidate's attempts on a version.
CREATE OR REPLACE FUNCTION guard_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v "assessment_versions"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."assessment_version_id" <> OLD."assessment_version_id" OR NEW."rubric_version_id" <> OLD."rubric_version_id"
      OR NEW."candidate_user_id" <> OLD."candidate_user_id" OR NEW."attempt_number" <> OLD."attempt_number" THEN
      RAISE EXCEPTION 'attempt identity is immutable';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO v FROM "assessment_versions" WHERE "id" = NEW."assessment_version_id";
  IF v."status" <> 'PUBLISHED' THEN RAISE EXCEPTION 'assessment version is not published'; END IF;
  IF NEW."invitation_id" IS NULL AND (
    SELECT count(*) FROM "assessment_attempts"
    WHERE "assessment_version_id" = NEW."assessment_version_id" AND "candidate_user_id" = NEW."candidate_user_id" AND "invitation_id" IS NULL
  ) >= v."max_attempts" THEN
    RAISE EXCEPTION 'maximum attempts exceeded';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "assessment_rubric_versions" WHERE "id" = NEW."rubric_version_id" AND "published_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'rubric is not published';
  END IF;
  RETURN NEW;
END $$;
