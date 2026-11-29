-- Hand-written only (Milestone 9, slice 3): a draft can be closed without ever being published.
-- No table or column changes. `migrate diff` cannot see this; see docs/database.md.
--
-- In 20261201100000_job_posts, the location and status-date checks applied to every status but
-- DRAFT, so closing a draft that had no location or publish date was refused, although the status
-- rules allow DRAFT -> CLOSED. Both checks now apply to OPEN and PAUSED jobs only. A job that was
-- published keeps its location and publish date when closed, because a closed job cannot change
-- (job_posts_guard).

ALTER TABLE "job_posts" DROP CONSTRAINT "job_posts_location";
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_location"
  CHECK ("status" NOT IN ('OPEN', 'PAUSED') OR "work_mode" = 'REMOTE' OR ("city" IS NOT NULL AND btrim("city") <> '' AND "country_code" IS NOT NULL));

ALTER TABLE "job_posts" DROP CONSTRAINT "job_posts_status_dates";
ALTER TABLE "job_posts" ADD CONSTRAINT "job_posts_status_dates" CHECK (
  ("status" NOT IN ('OPEN', 'PAUSED') OR "published_at" IS NOT NULL)
  AND ("status" <> 'PAUSED' OR "paused_at" IS NOT NULL)
  AND ("status" <> 'CLOSED' OR "closed_at" IS NOT NULL)
);
