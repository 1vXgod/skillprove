-- AlterEnum
ALTER TYPE "AssessmentInvitationStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "assessment_invitations" ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3);

-- ---------------------------------------------------------------------------
-- Hand-written rules (Milestone 12, slice 3). `migrate diff` does not see them.
-- The new enum value is compared as text here: PostgreSQL does not allow a value added in the same
-- transaction to be used as a constant, and these statements run in one.
-- ---------------------------------------------------------------------------

-- A cancelled invitation carries its date.
ALTER TABLE "assessment_invitations" DROP CONSTRAINT "assessment_invitations_status_dates";
ALTER TABLE "assessment_invitations" ADD CONSTRAINT "assessment_invitations_status_dates" CHECK (
  ("status" <> 'ACCEPTED' OR "accepted_at" IS NOT NULL)
  AND ("status" <> 'DECLINED' OR "declined_at" IS NOT NULL)
  AND ("status" <> 'EXPIRED' OR "expired_at" IS NOT NULL)
  AND ("status" <> 'COMPLETED' OR ("completed_at" IS NOT NULL AND "accepted_at" IS NOT NULL))
  AND ("status"::text <> 'CANCELLED' OR "cancelled_at" IS NOT NULL)
);

-- As in 20261205100000_assessment_invitations, with two changes:
-- 1. The candidate's visibility must reach verified companies (VERIFIED_COMPANIES, ALL_COMPANIES or
--    PUBLIC), the same rule discovery uses, so a discoverable but private candidate can never be
--    invited, however the company learned their ID.
-- 2. The company may cancel a PENDING invitation: PENDING -> CANCELLED, final, with its date. No
--    wait follows a cancel, but it still counts toward the 30 per company per 24 hours.
CREATE OR REPLACE FUNCTION guard_assessment_invitation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtext('assessment_invitations:' || NEW."company_id"::text));
    IF NEW."status" <> 'PENDING' OR NEW."accepted_at" IS NOT NULL OR NEW."declined_at" IS NOT NULL OR NEW."expired_at" IS NOT NULL
       OR NEW."completed_at" IS NOT NULL OR NEW."cancelled_at" IS NOT NULL
       OR NEW."result_score" IS NOT NULL OR NEW."result_skills" IS NOT NULL OR NEW."consent_shown" IS NOT NULL THEN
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
        AND s."visibility" IN ('VERIFIED_COMPANIES', 'ALL_COMPANIES', 'PUBLIC')
    ) THEN
      RAISE EXCEPTION 'invitation_candidate: only an active, discoverable candidate visible to verified companies can be invited' USING ERRCODE = 'check_violation';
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

  IF OLD."status"::text IN ('DECLINED', 'EXPIRED', 'COMPLETED', 'CANCELLED') THEN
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
    (OLD."status" = 'PENDING' AND NEW."status"::text IN ('ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED'))
    OR (OLD."status" = 'ACCEPTED' AND NEW."status" IN ('COMPLETED', 'EXPIRED'))
  ) THEN
    RAISE EXCEPTION 'invitation_transition: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."cancelled_at" IS NOT NULL AND NEW."status"::text <> 'CANCELLED' THEN
    RAISE EXCEPTION 'invitation_frozen: only a cancelled invitation has a cancel date' USING ERRCODE = 'check_violation';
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
