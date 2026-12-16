-- Milestone 13, slice 1 (decided 2026-12-16): judgements of written answers, and the rule that
-- written results never reach verified scores. Additive: one new enum and table, new triggers and
-- one partial unique index, and guard_score_input replaced with one more condition. No existing
-- row changes.

-- CreateEnum
CREATE TYPE "WrittenJudgement" AS ENUM ('MET', 'PARTLY', 'NOT_MET');

-- CreateTable
CREATE TABLE "evaluation_answer_judgements" (
    "id" UUID NOT NULL,
    "evaluation_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "criterion_index" INTEGER NOT NULL,
    "judgement" "WrittenJudgement" NOT NULL,
    "rationale" TEXT NOT NULL,
    "excerpt" TEXT,
    "content_erased_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_answer_judgements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "evaluation_answer_judgements_question_id_idx" ON "evaluation_answer_judgements"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_answer_judgements_evaluation_id_question_id_crit_key" ON "evaluation_answer_judgements"("evaluation_id", "question_id", "criterion_index");

-- AddForeignKey
ALTER TABLE "evaluation_answer_judgements" ADD CONSTRAINT "evaluation_answer_judgements_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "evaluations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_answer_judgements" ADD CONSTRAINT "evaluation_answer_judgements_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "assessment_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written rules (migrate diff cannot see them).

ALTER TABLE "evaluation_answer_judgements"
  ADD CONSTRAINT "evaluation_answer_judgements_criterion_index" CHECK ("criterion_index" >= 0),
  ADD CONSTRAINT "evaluation_answer_judgements_rationale_length" CHECK (char_length(btrim("rationale")) BETWEEN 1 AND 500),
  ADD CONSTRAINT "evaluation_answer_judgements_excerpt_length" CHECK ("excerpt" IS NULL OR char_length("excerpt") BETWEEN 1 AND 500),
  -- Erasing removes the quote and records when; a quote never comes back.
  ADD CONSTRAINT "evaluation_answer_judgements_erased" CHECK ("content_erased_at" IS NULL OR "excerpt" IS NULL);

-- Judgements belong to an AI or human evaluation, for an answered short answer or scenario question of
-- the attempt's own version, and a criterion that exists. They are written only while the evaluation
-- is pending; afterwards the only change allowed is erasing the quote.
CREATE FUNCTION guard_answer_judgement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_evaluation_id uuid;
  finished boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN row_evaluation_id := OLD."evaluation_id"; ELSE row_evaluation_id := NEW."evaluation_id"; END IF;
  SELECT "status" <> 'PENDING' INTO finished FROM "evaluations" WHERE "id" = row_evaluation_id;
  IF TG_OP = 'DELETE' THEN
    IF finished THEN RAISE EXCEPTION 'finished evaluation is immutable'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND finished THEN
    IF NEW."excerpt" IS NOT NULL OR NEW."content_erased_at" IS NULL
      OR (to_jsonb(NEW) - ARRAY['excerpt','content_erased_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['excerpt','content_erased_at']) THEN
      RAISE EXCEPTION 'finished evaluation is immutable';
    END IF;
    RETURN NEW;
  END IF;
  IF finished THEN RAISE EXCEPTION 'finished evaluation is immutable'; END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM "evaluations" e
    JOIN "assessment_attempts" a ON a."id" = e."attempt_id"
    JOIN "assessment_submissions" s ON s."id" = e."submission_id"
    JOIN "assessment_questions" q ON q."id" = NEW."question_id" AND q."assessment_version_id" = a."assessment_version_id"
    WHERE e."id" = NEW."evaluation_id"
      AND e."evaluator_type"::text IN ('AI', 'HUMAN')
      AND q."answer_key"->>'kind' IN ('short_answer', 'scenario')
      AND jsonb_typeof(q."answer_key"->'expectedCriteria') = 'array'
      AND NEW."criterion_index" < jsonb_array_length(q."answer_key"->'expectedCriteria')
      AND jsonb_typeof(s."responses"->(q."id"::text)) = 'string'
      AND btrim(s."responses"->>(q."id"::text)) <> ''
  ) THEN
    RAISE EXCEPTION 'judgement must be by an AI or human evaluation, for an answered written question of this attempt and an existing criterion';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER evaluation_answer_judgements_guard BEFORE INSERT OR UPDATE OR DELETE ON "evaluation_answer_judgements"
  FOR EACH ROW EXECUTE FUNCTION guard_answer_judgement();

-- A completed AI or human evaluation judges every criterion of every answered written question
-- exactly once. Unanswered written questions have no judgements and score 0.
CREATE FUNCTION guard_written_evaluation_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  required integer;
  actual integer;
BEGIN
  IF NEW."status" = 'COMPLETED' AND OLD."status" = 'PENDING' AND NEW."evaluator_type"::text IN ('AI', 'HUMAN') THEN
    SELECT COALESCE(SUM(jsonb_array_length(q."answer_key"->'expectedCriteria')), 0) INTO required
    FROM "assessment_attempts" a
    JOIN "assessment_submissions" s ON s."id" = NEW."submission_id"
    JOIN "assessment_questions" q ON q."assessment_version_id" = a."assessment_version_id"
    WHERE a."id" = NEW."attempt_id"
      AND q."answer_key"->>'kind' IN ('short_answer', 'scenario')
      AND jsonb_typeof(q."answer_key"->'expectedCriteria') = 'array'
      AND jsonb_typeof(s."responses"->(q."id"::text)) = 'string'
      AND btrim(s."responses"->>(q."id"::text)) <> '';
    SELECT count(*) INTO actual FROM "evaluation_answer_judgements" j WHERE j."evaluation_id" = NEW."id";
    IF actual <> required THEN
      RAISE EXCEPTION 'completed evaluation must judge every criterion of every answered written question (% of %)', actual, required;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER evaluations_written_complete BEFORE UPDATE ON "evaluations"
  FOR EACH ROW EXECUTE FUNCTION guard_written_evaluation_complete();

-- One original AI evaluation per attempt at a time. A failed one does not count, so evaluation can be
-- retried; a person's correction is a new evaluation that supersedes it.
CREATE UNIQUE INDEX "evaluations_one_ai_per_attempt" ON "evaluations"("attempt_id")
  WHERE "evaluator_type" = 'AI' AND "supersedes_evaluation_id" IS NULL AND "status" <> 'FAILED';

-- Decision 4 (2026-12-16): written results count toward invitation results only, never the public
-- Skill Passport. Verified score evidence must be an automatic evaluation (objective questions scored
-- by code), so neither an AI evaluation nor a company reviewer's can change a verified score.
-- As in 20261103100000_core_data_models, with that one condition added.
CREATE OR REPLACE FUNCTION guard_score_input() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "verified_skill_score_calculations" c
    JOIN "evaluations" e ON e."id" = NEW."evaluation_id"
    JOIN "assessment_attempts" a ON a."id" = e."attempt_id"
    JOIN "assessment_skills" s ON s."assessment_version_id" = a."assessment_version_id" AND s."skill_id" = c."skill_id"
    WHERE c."id" = NEW."calculation_id" AND a."candidate_user_id" = c."user_id"
      AND e."status" = 'COMPLETED' AND e."review_status" <> 'REJECTED'
      AND e."evaluator_type"::text = 'AUTOMATIC'
  ) THEN
    RAISE EXCEPTION 'evaluation is not valid evidence for this verified score';
  END IF;
  RETURN NEW;
END $$;
