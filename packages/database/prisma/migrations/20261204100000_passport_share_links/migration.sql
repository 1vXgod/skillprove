-- CreateTable
CREATE TABLE "passport_share_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "last_viewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "passport_share_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "key" VARCHAR(200) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key","window_start")
);

-- CreateIndex
CREATE UNIQUE INDEX "passport_share_links_token_hash_key" ON "passport_share_links"("token_hash");

-- CreateIndex
CREATE INDEX "passport_share_links_user_id_created_at_idx" ON "passport_share_links"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "passport_share_links" ADD CONSTRAINT "passport_share_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written rules (migrate diff cannot see these). Milestone 11a, slice 4.
-- ---------------------------------------------------------------------------

-- Only the SHA-256 of the token is stored, as 64 hex characters. A label is required, trimmed,
-- 1 to 60 characters. Expiry, when set, is after creation. Counts never go below zero.
ALTER TABLE "passport_share_links" ADD CONSTRAINT "passport_share_links_token_hash" CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "passport_share_links" ADD CONSTRAINT "passport_share_links_label" CHECK ("label" = btrim("label") AND char_length("label") BETWEEN 1 AND 60);
ALTER TABLE "passport_share_links" ADD CONSTRAINT "passport_share_links_expiry" CHECK ("expires_at" IS NULL OR "expires_at" > "created_at");
ALTER TABLE "passport_share_links" ADD CONSTRAINT "passport_share_links_views" CHECK ("view_count" >= 0);
ALTER TABLE "rate_limit_buckets" ADD CONSTRAINT "rate_limit_buckets_count" CHECK ("count" >= 0);

-- At most 5 active links (not revoked, not expired) per user, checked on insert under a per-user
-- lock so two concurrent creates cannot both pass. After creation only the revoke time, the view
-- count (never down) and the last view change; revoked is final.
CREATE FUNCTION guard_passport_share_link() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtext('passport_share_links:' || NEW."user_id"::text));
    IF NEW."revoked_at" IS NOT NULL OR NEW."view_count" <> 0 OR NEW."last_viewed_at" IS NOT NULL THEN
      RAISE EXCEPTION 'passport_link_new: a link starts unrevoked and unviewed' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM "passport_share_links" l
        WHERE l."user_id" = NEW."user_id" AND l."revoked_at" IS NULL AND (l."expires_at" IS NULL OR l."expires_at" > now())) >= 5 THEN
      RAISE EXCEPTION 'passport_link_limit: at most 5 active links per user' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."user_id" <> OLD."user_id" OR NEW."token_hash" <> OLD."token_hash" OR NEW."label" <> OLD."label"
     OR NEW."created_at" <> OLD."created_at" OR NEW."expires_at" IS DISTINCT FROM OLD."expires_at" THEN
    RAISE EXCEPTION 'passport_link_frozen: only the revoke time and views change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."revoked_at" IS NOT NULL AND NEW."revoked_at" IS DISTINCT FROM OLD."revoked_at" THEN
    RAISE EXCEPTION 'passport_link_revoked: revoked is final' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."view_count" < OLD."view_count" THEN
    RAISE EXCEPTION 'passport_link_views: the view count never goes down' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER passport_share_links_guard BEFORE INSERT OR UPDATE ON "passport_share_links"
  FOR EACH ROW EXECUTE FUNCTION guard_passport_share_link();
