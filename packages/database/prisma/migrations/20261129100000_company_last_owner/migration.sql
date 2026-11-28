-- Hand-written only (Milestone 8, slice 3): a company always keeps at least one active OWNER.
-- No table, column or existing constraint changes. `migrate diff` cannot see this; see
-- docs/database.md.
--
-- The API refuses such changes first; this is the backstop for races and for code that
-- bypasses the repository. The check runs at the end of each statement (INITIALLY IMMEDIATE), so
-- a transaction that swaps owners promotes the new one before demoting the old one. It is
-- DEFERRABLE, so a transaction that really needs the other order can run
-- `SET CONSTRAINTS company_members_keep_owner DEFERRED` and be checked at commit instead.
--
-- Only changes that take an active OWNER away are checked (a role change, a status change or a
-- delete), and only for companies that are not deleted. Creating a company and its first owner
-- happens in one transaction and adds an owner, so it is never blocked.
--
-- Deleting an account is never blocked either: anonymizeIdentity marks the user ANONYMIZED first,
-- and memberships of anonymized users are not checked. Such a company is left without an active
-- owner (audited as company.owner_missing) until a platform administrator assigns one.

CREATE FUNCTION guard_company_last_owner() RETURNS trigger AS $$
BEGIN
  IF OLD."role" = 'OWNER' AND OLD."status" = 'ACTIVE'
     AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = OLD."user_id" AND u."status" = 'ANONYMIZED') THEN
    IF NOT EXISTS (
      SELECT 1 FROM "company_members" m
      WHERE m."company_id" = OLD."company_id" AND m."role" = 'OWNER' AND m."status" = 'ACTIVE'
    ) AND EXISTS (
      SELECT 1 FROM "companies" c WHERE c."id" = OLD."company_id" AND c."deleted_at" IS NULL
    ) THEN
      RAISE EXCEPTION 'company_last_owner: a company must keep at least one active owner'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER company_members_keep_owner
  AFTER UPDATE OF "role", "status", "company_id" OR DELETE ON "company_members"
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION guard_company_last_owner();
